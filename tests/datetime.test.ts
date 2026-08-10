import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  daysUntil,
  formatCountdown,
  formatSchedule,
  fromDatetimeLocalValue,
  jstDateKey,
  toDatetimeLocalValue,
} from "../src/lib/datetime";

// 日本の未来イベントを扱うので、UTC と JST の境界を取り違えると
// 「9月19日の発表」が一覧で18日に並ぶといった事故になる。ここは厚めに検証する。
const BOJ_MEETING = new Date("2026-09-19T03:00:00.000Z"); // JST 12:00

describe("formatSchedule", () => {
  it("EXACT は時刻まで出す", () => {
    assert.equal(formatSchedule(BOJ_MEETING, "EXACT"), "2026年9月19日 12:00");
  });

  it("DAY は時刻を出さない", () => {
    assert.equal(formatSchedule(BOJ_MEETING, "DAY"), "2026年9月19日");
  });

  it("MONTH は月まで", () => {
    assert.equal(formatSchedule(BOJ_MEETING, "MONTH"), "2026年9月");
  });

  it("QUARTER は四半期表記", () => {
    assert.equal(formatSchedule(BOJ_MEETING, "QUARTER"), "2026年 第3四半期");
  });

  it("曜日を付けられる", () => {
    assert.equal(
      formatSchedule(BOJ_MEETING, "DAY", { withWeekday: true }),
      "2026年9月19日(土)",
    );
  });
});

describe("jstDateKey", () => {
  it("JST の日付でキーを作る", () => {
    assert.equal(jstDateKey(BOJ_MEETING), "2026-09-19");
  });

  it("UTC 15:00 以降は JST の翌日になる", () => {
    assert.equal(jstDateKey(new Date("2026-09-19T15:30:00Z")), "2026-09-20");
  });

  it("UTC 14:59 はまだ JST の当日", () => {
    assert.equal(jstDateKey(new Date("2026-09-19T14:59:00Z")), "2026-09-19");
  });
});

describe("datetime-local の変換", () => {
  it("往復しても同じ時刻になる", () => {
    const roundTrip = fromDatetimeLocalValue(toDatetimeLocalValue(BOJ_MEETING));
    assert.equal(roundTrip.getTime(), BOJ_MEETING.getTime());
  });

  it("入力値は JST として解釈する", () => {
    assert.equal(
      fromDatetimeLocalValue("2026-09-19T12:00").toISOString(),
      "2026-09-19T03:00:00.000Z",
    );
  });
});

describe("カウントダウン", () => {
  const now = new Date("2026-09-10T03:00:00Z");

  it("当日は「今日」", () => {
    assert.equal(formatCountdown(new Date("2026-09-10T09:00:00Z"), now), "今日");
  });

  it("翌日は「明日」", () => {
    assert.equal(formatCountdown(new Date("2026-09-11T03:00:00Z"), now), "明日");
  });

  it("数日先は日数表示", () => {
    assert.equal(
      formatCountdown(new Date("2026-09-13T03:00:00Z"), now),
      "あと3日",
    );
  });

  it("過ぎたものは「終了」", () => {
    assert.equal(formatCountdown(new Date("2026-09-01T03:00:00Z"), now), "終了");
    assert.equal(daysUntil(new Date("2026-09-01T03:00:00Z"), now), null);
  });
});
