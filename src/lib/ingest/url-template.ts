import { jstDateKey } from "../datetime";

/**
 * 予定表ページの URL テンプレート展開。
 *
 * e-Stat の公表予定一覧のように、取得したい期間を URL クエリで指定できる
 * ソースがある。「今週・来週」を狙い撃ちするには、実行日を起点に URL を
 * 組み立てる必要があるため、プレースホルダを用意する。
 *
 *   https://www.e-stat.go.jp/release-calendar
 *     ?startYear={{start.year}}&startMonth={{start.month}}&startDay={{start.day}}
 *     &endYear={{end.year}}&endMonth={{end.month}}&endDay={{end.day}}
 *
 * 日付はすべて JST 基準。`start` は実行日、`end` は実行日 + windowDays。
 *
 * ゼロ埋めの有無はサイトによって違う（e-Stat は月日ともゼロ埋め無し）ので
 * 両方を用意している。
 */

type Field =
  | "year"
  | "month"
  | "month2"
  | "day"
  | "day2"
  | "date"
  | "compact";

const PLACEHOLDER =
  /\{\{\s*(start|end)\.(year|month2|month|day2|day|date|compact)\s*\}\}/g;

function render(dateKey: string, field: Field): string {
  const [year, month, day] = dateKey.split("-") as [string, string, string];
  switch (field) {
    case "year":
      return year;
    case "month":
      return String(Number(month));
    case "month2":
      return month;
    case "day":
      return String(Number(day));
    case "day2":
      return day;
    case "date":
      return dateKey;
    case "compact":
      return `${year}${month}${day}`;
  }
}

export interface ResolveOptions {
  /** 今日から何日先までを対象にするか */
  windowDays?: number;
  /** 起点日（テスト用に差し替え可能） */
  now?: Date;
}

export function resolveUrlTemplate(
  template: string,
  options: ResolveOptions = {},
): string {
  const now = options.now ?? new Date();
  const windowDays = options.windowDays ?? 14;

  const startKey = jstDateKey(now);
  const endKey = jstDateKey(new Date(now.getTime() + windowDays * 86_400_000));

  return template.replace(PLACEHOLDER, (_match, which: string, field: string) =>
    render(which === "start" ? startKey : endKey, field as Field),
  );
}

/** テンプレート変数を含むか（管理画面の表示分岐に使う） */
export function hasTemplatePlaceholders(url: string): boolean {
  PLACEHOLDER.lastIndex = 0;
  return PLACEHOLDER.test(url);
}

/** 対象期間の表示用ラベル。LLM に「いつからいつまでの予定か」を伝えるのにも使う。 */
export function windowLabel(options: ResolveOptions = {}): {
  start: string;
  end: string;
} {
  const now = options.now ?? new Date();
  const windowDays = options.windowDays ?? 14;
  return {
    start: jstDateKey(now),
    end: jstDateKey(new Date(now.getTime() + windowDays * 86_400_000)),
  };
}
