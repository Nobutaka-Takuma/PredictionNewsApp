import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  X_MAX_WEIGHTED_LENGTH,
  composePostBody,
  weightedLength,
} from "../src/lib/llm/social-copy";

describe("weightedLength", () => {
  it("日本語は1文字2カウント", () => {
    assert.equal(weightedLength("あ".repeat(139)), 278);
  });

  it("半角英数は1カウント", () => {
    assert.equal(weightedLength("abc123"), 6);
  });

  it("URL は長さに関わらず23カウント", () => {
    assert.equal(
      weightedLength("https://example.com/very/long/path/that/goes/on/and/on"),
      23,
    );
  });

  it("上限は280", () => {
    assert.equal(X_MAX_WEIGHTED_LENGTH, 280);
  });
});

describe("composePostBody", () => {
  it("本文・ハッシュタグ・URL を組み立てる", () => {
    const body = composePostBody(
      {
        body: "9月19日、日銀が金融政策決定会合の結果を公表します。",
        hashtags: ["日銀", "金融政策"],
        angle: "素朴な疑問",
      },
      "https://example.com/events/x",
    );
    assert.ok(body.includes("#日銀 #金融政策"));
    assert.ok(body.endsWith("https://example.com/events/x"));
  });

  it("ハッシュタグは2個までに絞り、#の重複を防ぐ", () => {
    const body = composePostBody(
      { body: "本文", hashtags: ["#a", "b", "c"], angle: "" },
      "https://example.com/x",
    );
    assert.ok(body.includes("#a #b"));
    assert.ok(!body.includes("##"));
    assert.ok(!body.includes("#c"));
  });

  it("ハッシュタグが空でも壊れない", () => {
    const body = composePostBody(
      { body: "本文", hashtags: [], angle: "" },
      "https://example.com/x",
    );
    assert.equal(body, "本文\n\nhttps://example.com/x");
  });
});
