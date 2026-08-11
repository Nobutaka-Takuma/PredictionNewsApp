import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  hasTemplatePlaceholders,
  resolveUrlTemplate,
  windowLabel,
} from "../src/lib/ingest/url-template";

// 2026-09-19 12:00 JST を基準日にする
const NOW = new Date("2026-09-19T03:00:00.000Z");

describe("resolveUrlTemplate", () => {
  it("e-Stat の公表予定URLを実行日起点で組み立てる", () => {
    const template =
      "https://www.e-stat.go.jp/release-calendar" +
      "?startYear={{start.year}}&startMonth={{start.month}}&startDay={{start.day}}" +
      "&endYear={{end.year}}&endMonth={{end.month}}&endDay={{end.day}}";

    const resolved = resolveUrlTemplate(template, { windowDays: 14, now: NOW });

    assert.equal(
      resolved,
      "https://www.e-stat.go.jp/release-calendar" +
        "?startYear=2026&startMonth=9&startDay=19" +
        "&endYear=2026&endMonth=10&endDay=3",
    );
  });

  it("ゼロ埋め有無を出し分けられる（e-Statはゼロ埋め無しを要求する）", () => {
    // 1桁の月日で差が出る日を使う
    const singleDigit = new Date("2026-09-05T03:00:00.000Z");
    assert.equal(
      resolveUrlTemplate(
        "{{start.month}}|{{start.month2}}|{{start.day}}|{{start.day2}}",
        { now: singleDigit },
      ),
      "9|09|5|05",
    );
  });

  it("date と compact も使える", () => {
    assert.equal(
      resolveUrlTemplate("{{start.date}}|{{start.compact}}", { now: NOW }),
      "2026-09-19|20260919",
    );
  });

  it("月をまたぐ期間を正しく計算する", () => {
    assert.equal(
      resolveUrlTemplate("{{end.date}}", { windowDays: 30, now: NOW }),
      "2026-10-19",
    );
  });

  it("年をまたぐ期間を正しく計算する", () => {
    assert.equal(
      resolveUrlTemplate("{{end.date}}", { windowDays: 120, now: NOW }),
      "2027-01-17",
    );
  });

  it("JST基準で展開する（UTC深夜は翌日扱い）", () => {
    const lateUtc = new Date("2026-09-19T15:30:00Z"); // JST では 9/20
    assert.equal(
      resolveUrlTemplate("{{start.date}}", { windowDays: 0, now: lateUtc }),
      "2026-09-20",
    );
  });

  it("プレースホルダが無いURLはそのまま返す", () => {
    const url = "https://www.boj.or.jp/about/calendar/index.htm";
    assert.equal(resolveUrlTemplate(url, { now: NOW }), url);
  });

  it("未知のプレースホルダは触らない", () => {
    assert.equal(
      resolveUrlTemplate("{{start.week}}", { now: NOW }),
      "{{start.week}}",
    );
  });
});

describe("hasTemplatePlaceholders", () => {
  it("テンプレート変数の有無を判定する", () => {
    assert.equal(hasTemplatePlaceholders("https://a.test?d={{start.date}}"), true);
    assert.equal(hasTemplatePlaceholders("https://a.test"), false);
  });

  it("連続で呼んでも結果が変わらない（正規表現の状態が残らない）", () => {
    const url = "https://a.test?d={{start.date}}";
    assert.equal(hasTemplatePlaceholders(url), true);
    assert.equal(hasTemplatePlaceholders(url), true);
    assert.equal(hasTemplatePlaceholders(url), true);
  });
});

describe("windowLabel", () => {
  it("対象期間をJSTの日付で返す", () => {
    assert.deepEqual(windowLabel({ windowDays: 7, now: NOW }), {
      start: "2026-09-19",
      end: "2026-09-26",
    });
  });
});
