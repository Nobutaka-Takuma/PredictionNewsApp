import { SchedulePrecision } from "./constants";

/**
 * このメディアは日本の未来イベントを扱うため、表示は常に JST 固定。
 * DB には UTC で保存し、表示時にだけ Asia/Tokyo に変換する。
 */
export const DISPLAY_TIME_ZONE = "Asia/Tokyo";

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"] as const;

function jstParts(date: Date) {
  // Intl を使って JST の年月日時分を取り出す（サーバの TZ に依存しない）
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: DISPLAY_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour === "24" ? "0" : parts.hour),
    minute: Number(parts.minute),
  };
}

/** JST での曜日 (0=日) */
function jstWeekday(date: Date): number {
  const { year, month, day } = jstParts(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * 予定日時を確度に応じて表示する。
 * 「日付は決まっているが時刻は未定」を「0時発表」と誤読させないための関数。
 */
export function formatSchedule(
  date: Date,
  precision: string = SchedulePrecision.DAY,
  options: { withWeekday?: boolean } = {},
): string {
  const { year, month, day, hour, minute } = jstParts(date);
  const weekday = options.withWeekday
    ? `(${WEEKDAYS_JA[jstWeekday(date)]})`
    : "";

  switch (precision) {
    case SchedulePrecision.QUARTER: {
      const quarter = Math.floor((month - 1) / 3) + 1;
      return `${year}年 第${quarter}四半期`;
    }
    case SchedulePrecision.MONTH:
      return `${year}年${month}月`;
    case SchedulePrecision.EXACT:
      return `${year}年${month}月${day}日${weekday} ${String(hour).padStart(2, "0")}:${String(
        minute,
      ).padStart(2, "0")}`;
    case SchedulePrecision.DAY:
    default:
      return `${year}年${month}月${day}日${weekday}`;
  }
}

/** 一覧のグルーピング用キー。JST の YYYY-MM-DD。 */
export function jstDateKey(date: Date): string {
  const { year, month, day } = jstParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 「あと3日」のような相対表現。過去なら null。 */
export function daysUntil(date: Date, now: Date = new Date()): number | null {
  const a = new Date(`${jstDateKey(now)}T00:00:00Z`).getTime();
  const b = new Date(`${jstDateKey(date)}T00:00:00Z`).getTime();
  const diff = Math.round((b - a) / 86_400_000);
  return diff < 0 ? null : diff;
}

export function formatCountdown(date: Date, now: Date = new Date()): string {
  const d = daysUntil(date, now);
  if (d === null) return "終了";
  if (d === 0) return "今日";
  if (d === 1) return "明日";
  if (d < 7) return `あと${d}日`;
  if (d < 30) return `あと${Math.floor(d / 7)}週間`;
  return `あと${Math.floor(d / 30)}ヶ月`;
}

/** ISO8601（datetime-local 入力用、JST） */
export function toDatetimeLocalValue(date: Date): string {
  const { year, month, day, hour, minute } = jstParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(
    hour,
  ).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** datetime-local の値（JST として解釈）を UTC の Date に戻す */
export function fromDatetimeLocalValue(value: string): Date {
  // JST は UTC+9 固定（サマータイムなし）なのでオフセットを直接付与できる
  return new Date(`${value}:00+09:00`);
}

/** 今日の JST 日付キー */
export function todayKey(): string {
  return jstDateKey(new Date());
}
