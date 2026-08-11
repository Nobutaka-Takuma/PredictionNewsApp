// テスト用DBの用意は他の import より先に走らせる必要がある
import { cleanupTestDb } from "./helpers/test-db";

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { prisma } from "../src/lib/db";
import { runIngest } from "../src/lib/ingest/pipeline";
import { DEFAULT_CATEGORIES, EventStatus, SourceKind } from "../src/lib/constants";

/**
 * 予定表ソースの取り込みを端から端まで通す。
 *
 * Anthropic の API はローカルのモックに差し替える（ANTHROPIC_BASE_URL）。
 * これにより「ページ取得 → 表の構造化 → LLM リクエスト組み立て → 応答のパース
 * → 重複排除 → DRAFT 保存」までが実際のコードで検証できる。
 */

const PAGE_PORT = 43_131;
const API_PORT = 43_132;
const PAGE_BASE = `http://127.0.0.1:${PAGE_PORT}`;

const CALENDAR_HTML = `<html><head><title>公表予定一覧</title></head><body>
<nav>ナビゲーション</nav>
<main>
<table>
  <tr><th>公表予定日</th><th>時刻</th><th>統計名</th><th>担当府省</th></tr>
  <tr><td>2026年9月19日</td><td>8:30</td><td>消費者物価指数</td><td>総務省</td></tr>
  <tr><td>2026年9月24日</td><td>8:50</td><td>機械受注統計調査</td><td>内閣府</td></tr>
</table>
</main>
<footer>フッター</footer>
</body></html>`;

/** モックLLMが返す抽出結果 */
const EXTRACTION = {
  containsFutureEvent: true,
  reason: "公表予定日が明示されている予定表のため",
  events: [
    {
      title: "消費者物価指数の公表",
      summary:
        "総務省が消費者物価指数を公表します。物価の伸びが日銀の目標にどこまで近づくかが焦点です。",
      body: "",
      scheduledDate: "2026-09-19",
      scheduledTime: "08:30",
      precision: "EXACT",
      isTentative: false,
      publisher: "総務省",
      categorySlug: "economy",
      importance: 4,
      tags: ["物価", "統計"],
      marketQuestion: "コアCPIは前年同月比2.0%を上回るか？",
      confidence: 0.9,
    },
    {
      title: "機械受注統計調査の公表",
      summary:
        "内閣府が機械受注統計調査を公表します。設備投資の先行指標として注目されます。",
      body: "",
      scheduledDate: "2026-09-24",
      scheduledTime: "08:50",
      precision: "EXACT",
      isTentative: false,
      publisher: "内閣府",
      categorySlug: "economy",
      importance: 3,
      tags: ["設備投資"],
      marketQuestion: "機械受注は前月比プラスになるか？",
      confidence: 0.85,
    },
    {
      // 過去日。パイプライン側の最終防衛線で捨てられるはず。
      title: "過ぎた予定",
      summary: "これは過去の日付なので保存されてはいけません。",
      body: "",
      scheduledDate: "2020-01-01",
      scheduledTime: null,
      precision: "DAY",
      isTentative: false,
      publisher: "総務省",
      categorySlug: "economy",
      importance: 1,
      tags: [],
      marketQuestion: "―",
      confidence: 0.5,
    },
  ],
};

let pageServer: Server;
let apiServer: Server;

/** モックLLMが受け取ったリクエストボディ */
const llmRequests: Array<Record<string, unknown>> = [];

before(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${API_PORT}`;

  pageServer = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(CALENDAR_HTML);
  });
  await new Promise<void>((resolve) =>
    pageServer.listen(PAGE_PORT, "127.0.0.1", resolve),
  );

  // 抽出はストリーミングで受けるので、モックも SSE で返す
  apiServer = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      llmRequests.push(JSON.parse(body));

      const payload = JSON.stringify(EXTRACTION);
      const send = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });

      send("message_start", {
        type: "message_start",
        message: {
          id: "msg_test",
          type: "message",
          role: "assistant",
          model: "claude-opus-5",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1200, output_tokens: 0 },
        },
      });
      send("content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      });
      send("content_block_delta", {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: payload },
      });
      send("content_block_stop", { type: "content_block_stop", index: 0 });
      send("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 800 },
      });
      send("message_stop", { type: "message_stop" });
      res.end();
    });
  });
  await new Promise<void>((resolve) =>
    apiServer.listen(API_PORT, "127.0.0.1", resolve),
  );

  for (const category of DEFAULT_CATEGORIES) {
    await prisma.category.create({ data: { ...category } });
  }
});

after(async () => {
  pageServer.close();
  apiServer.close();
  await prisma.$disconnect();
  cleanupTestDb();
});

describe("予定表ソースの取り込み", () => {
  it("1ページを1回のLLM呼び出しで処理し、未来の予定だけをDRAFTで保存する", async () => {
    await prisma.source.create({
      data: {
        name: "テスト公表予定",
        url: `${PAGE_BASE}/calendar?start={{start.date}}&end={{end.date}}`,
        kind: SourceKind.CALENDAR,
        publisher: "各府省",
        defaultCategorySlug: "economy",
        windowDays: 14,
      },
    });

    const summary = await runIngest({ kind: SourceKind.CALENDAR });

    assert.equal(summary.sources, 1);
    // ここが CALENDAR 経路の要点。3件抽出されても LLM 呼び出しは1回。
    assert.equal(llmRequests.length, 1, "LLM呼び出しは1ページにつき1回");
    assert.equal(summary.eventsCreated, 2, "過去日の1件は保存されない");

    const events = await prisma.event.findMany({ orderBy: { scheduledAt: "asc" } });
    assert.equal(events.length, 2);
    assert.ok(
      events.every((e) => e.status === EventStatus.DRAFT),
      "収集直後は必ず承認待ち",
    );
    assert.ok(!events.some((e) => e.title === "過ぎた予定"));
  });

  it("表の構造を保ったままLLMへ渡している", () => {
    const request = llmRequests[0]!;
    const messages = request.messages as Array<{ content: string }>;
    const prompt = messages[0]!.content;

    assert.ok(
      prompt.includes("2026年9月19日 | 8:30 | 消費者物価指数 | 総務省"),
      "表の列対応がプロンプトに残っていない",
    );
    assert.ok(!prompt.includes("ナビゲーション"), "ナビは除去されているべき");
    assert.ok(prompt.includes("これは予定表ページです"), "予定表用プロンプト");
  });

  it("展開後のURLでページを取りに行き、対象期間をプロンプトに明示する", () => {
    const messages = llmRequests[0]!.messages as Array<{ content: string }>;
    const prompt = messages[0]!.content;
    assert.ok(prompt.includes("/calendar?start="), prompt.slice(0, 200));
    assert.ok(prompt.includes("【対象期間】"));
  });

  it("予定表は出力枠を広く取る（数十件返るため）", () => {
    assert.equal(llmRequests[0]!.max_tokens, 32000);
  });

  it("時刻付きの行は EXACT として JST で保存される", async () => {
    const cpi = await prisma.event.findFirst({
      where: { title: { contains: "消費者物価指数" } },
    });
    assert.ok(cpi);
    assert.equal(cpi.scheduledPrecision, "EXACT");
    // 2026-09-19 08:30 JST = 2026-09-18 23:30 UTC
    assert.equal(cpi.scheduledAt.toISOString(), "2026-09-18T23:30:00.000Z");
  });

  it("一次情報URLには展開後の予定表URLが入る", async () => {
    const cpi = await prisma.event.findFirst({
      where: { title: { contains: "消費者物価指数" } },
    });
    assert.ok(cpi!.primaryUrl.startsWith(`${PAGE_BASE}/calendar?start=`));
  });

  it("内容が変わっていなければ2回目はLLMを呼ばない", async () => {
    const before = llmRequests.length;
    const summary = await runIngest({ kind: SourceKind.CALENDAR });

    assert.equal(llmRequests.length, before, "LLMが再度呼ばれている");
    assert.equal(summary.eventsCreated, 0);
  });

  it("別ソースが同じ予定を出しても重複として弾く", async () => {
    // 台帳をリセットして再抽出させ、重複排除だけを働かせる
    await prisma.fetchedItem.deleteMany();
    const eventsBefore = await prisma.event.count();

    const summary = await runIngest({ kind: SourceKind.CALENDAR });

    assert.equal(summary.eventsCreated, 0, "同じ予定が二重登録されている");
    assert.equal(await prisma.event.count(), eventsBefore);
    assert.ok(summary.eventsUpdated + summary.duplicates >= 2);
  });
});
