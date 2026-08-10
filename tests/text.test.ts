import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DUPLICATE_SIMILARITY_THRESHOLD,
  buildDedupeKey,
  canonicalizeTitle,
  similarity,
  slugifyTitle,
  truncate,
  uniqueSlug,
} from "../src/lib/text";

describe("canonicalizeTitle", () => {
  it("装飾括弧つきと無しを同一視する", () => {
    assert.equal(
      canonicalizeTitle("【お知らせ】金融政策決定会合の開催について"),
      canonicalizeTitle("金融政策決定会合の開催"),
    );
  });

  it("全角・半角の表記ゆれを吸収する", () => {
    assert.equal(
      canonicalizeTitle("ＧＤＰ速報 ２０２６"),
      canonicalizeTitle("GDP速報 2026"),
    );
  });

  it("括弧が二重でも剥がす", () => {
    assert.equal(
      canonicalizeTitle("【重要】(速報)決算発表"),
      canonicalizeTitle("決算発表"),
    );
  });
});

describe("buildDedupeKey", () => {
  it("同じ発表主体・同じ日・同義タイトルなら同一キーになる", () => {
    const a = buildDedupeKey({
      publisher: "日本銀行",
      title: "【重要】金融政策決定会合",
      dateKey: "2026-09-19",
    });
    const b = buildDedupeKey({
      publisher: "日本銀行",
      title: "金融政策決定会合",
      dateKey: "2026-09-19",
    });
    assert.equal(a, b);
  });

  it("日付が違えば別イベントとして扱う", () => {
    const a = buildDedupeKey({
      publisher: "日本銀行",
      title: "会合",
      dateKey: "2026-09-19",
    });
    const b = buildDedupeKey({
      publisher: "日本銀行",
      title: "会合",
      dateKey: "2026-09-20",
    });
    assert.notEqual(a, b);
  });

  it("発表主体が違えば別イベントとして扱う", () => {
    const a = buildDedupeKey({
      publisher: "総務省",
      title: "統計公表",
      dateKey: "2026-09-19",
    });
    const b = buildDedupeKey({
      publisher: "内閣府",
      title: "統計公表",
      dateKey: "2026-09-19",
    });
    assert.notEqual(a, b);
  });
});

describe("similarity", () => {
  it("表現違いの同一イベントをしきい値以上で拾う", () => {
    const score = similarity(
      "消費者物価指数(全国)の公表",
      "消費者物価指数（全国）公表",
    );
    assert.ok(
      score >= DUPLICATE_SIMILARITY_THRESHOLD,
      `期待: >=${DUPLICATE_SIMILARITY_THRESHOLD}, 実際: ${score}`,
    );
  });

  it("無関係なイベントはしきい値未満になる", () => {
    const score = similarity("日銀金融政策決定会合", "トヨタ自動車の決算発表");
    assert.ok(score < DUPLICATE_SIMILARITY_THRESHOLD, `実際: ${score}`);
  });
});

describe("slugifyTitle", () => {
  it("日本語を残しつつ装飾と記号を落として日付を付ける", () => {
    const slug = slugifyTitle(
      "【速報】GDP速報（2026年4-6月期）の公表について",
      "2026-08-15",
    );
    assert.ok(slug.endsWith("-2026-08-15"));
    assert.ok(!slug.includes("【"));
    assert.ok(!slug.includes("（"));
  });

  it("記号だけのタイトルでも空の slug にしない", () => {
    const slug = slugifyTitle("!!!???", "2026-08-15");
    assert.equal(slug, "event-2026-08-15");
  });
});

describe("uniqueSlug", () => {
  it("衝突したら連番を振る", async () => {
    const taken = new Set(["a-2026-01-01", "a-2026-01-01-2"]);
    const result = await uniqueSlug("a-2026-01-01", async (s) => taken.has(s));
    assert.equal(result, "a-2026-01-01-3");
  });

  it("衝突しなければそのまま返す", async () => {
    const result = await uniqueSlug("b-2026-01-01", async () => false);
    assert.equal(result, "b-2026-01-01");
  });
});

describe("truncate", () => {
  it("上限以内はそのまま", () => {
    assert.equal(truncate("あいうえお", 10), "あいうえお");
  });

  it("超過分は省略記号で丸める", () => {
    assert.equal(truncate("あいうえおかきくけこ", 5), "あいうえ…");
  });
});
