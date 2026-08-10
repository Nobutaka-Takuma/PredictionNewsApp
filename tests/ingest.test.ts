import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import {
  contentHashOf,
  fetchArticleBody,
  fetchHtmlItems,
  fetchRssItems,
  urlHash,
} from "../src/lib/ingest/fetchers";
import { buildScheduledAt } from "../src/lib/ingest/pipeline";

const PORT = 43_121;
const BASE = `http://127.0.0.1:${PORT}`;

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>テストフィード</title>
<item>
  <title>【お知らせ】金融政策決定会合の開催予定について</title>
  <link>${BASE}/news/a.html</link>
  <pubDate>Mon, 03 Aug 2026 09:00:00 +0900</pubDate>
  <description>2026年9月18日、19日に開催します。</description>
</item>
<item>
  <title>統計公表予定</title>
  <link>${BASE}/news/b.html</link>
  <description>短い抜粋</description>
</item>
</channel></rss>`;

const LIST_HTML = `<html><body><ul class="news">
<li><span>2026年9月1日</span><a href="/news/1.html">第1回審議会の開催について</a></li>
<li><span>2026年9月5日</span><a href="/news/2.html">パブリックコメントの募集</a></li>
</ul></body></html>`;

const ARTICLE_HTML = `<html><body>
<nav>グローバルメニュー</nav>
<article>${"審議会は9月1日に開催されます。".repeat(30)}</article>
<footer>フッターの著作権表示</footer>
</body></html>`;

let server: Server;

before(async () => {
  server = createServer((req, res) => {
    if (req.url === "/feed.xml") {
      res.writeHead(200, { "content-type": "application/xml" });
      res.end(RSS);
    } else if (req.url === "/list.html") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(LIST_HTML);
    } else if (req.url === "/notfound") {
      res.writeHead(404);
      res.end("nope");
    } else {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(ARTICLE_HTML);
    }
  });
  await new Promise<void>((resolve) => server.listen(PORT, "127.0.0.1", resolve));
});

after(() => {
  server.close();
});

describe("fetchRssItems", () => {
  it("フィードから記事を取り出す", async () => {
    const items = await fetchRssItems(`${BASE}/feed.xml`);
    assert.equal(items.length, 2);
    assert.equal(items[0]!.title, "【お知らせ】金融政策決定会合の開催予定について");
    assert.equal(items[0]!.publishedAt?.toISOString().slice(0, 10), "2026-08-03");
  });

  it("日付が無い記事は publishedAt を null にする", async () => {
    const items = await fetchRssItems(`${BASE}/feed.xml`);
    assert.equal(items[1]!.publishedAt, null);
  });
});

describe("fetchHtmlItems", () => {
  it("一覧ページからリンクと日付を拾い、相対URLを絶対化する", async () => {
    const items = await fetchHtmlItems(`${BASE}/list.html`, "ul.news li", "a");
    assert.equal(items.length, 2);
    assert.equal(items[0]!.url, `${BASE}/news/1.html`);
    assert.equal(items[0]!.title, "第1回審議会の開催について");
    assert.equal(items[1]!.publishedAt?.toISOString().slice(0, 10), "2026-09-05");
  });
});

describe("fetchArticleBody", () => {
  it("本文を取り出し、ナビとフッターは除く", async () => {
    const body = await fetchArticleBody(`${BASE}/news/1.html`);
    assert.ok(body.includes("審議会は9月1日に開催されます"));
    assert.ok(!body.includes("グローバルメニュー"));
    assert.ok(!body.includes("フッターの著作権表示"));
  });

  it("エラー応答は例外にする", async () => {
    await assert.rejects(() => fetchArticleBody(`${BASE}/notfound`), /HTTP 404/);
  });
});

describe("urlHash", () => {
  it("トラッキングパラメータを無視する", () => {
    assert.equal(
      urlHash("https://a.test/x?utm_source=x&b=1"),
      urlHash("https://a.test/x?b=1"),
    );
  });

  it("フラグメントを無視する", () => {
    assert.equal(urlHash("https://a.test/x#sec"), urlHash("https://a.test/x"));
  });

  it("別ページは別ハッシュ", () => {
    assert.notEqual(urlHash("https://a.test/x"), urlHash("https://a.test/y"));
  });
});

describe("contentHashOf", () => {
  it("同じ内容なら同じハッシュ", () => {
    assert.equal(contentHashOf("題", "本文"), contentHashOf("題", "本文"));
  });

  it("本文が変われば変わる（＝再抽出の対象になる）", () => {
    assert.notEqual(contentHashOf("題", "本文"), contentHashOf("題", "本文2"));
  });
});

describe("buildScheduledAt", () => {
  it("LLM の日付・時刻を JST として解釈する", () => {
    const date = buildScheduledAt({
      scheduledDate: "2026-09-19",
      scheduledTime: "12:00",
      precision: "EXACT",
    });
    assert.equal(date?.toISOString(), "2026-09-19T03:00:00.000Z");
  });

  it("DAY 精度では時刻を無視して 0 時にする", () => {
    const date = buildScheduledAt({
      scheduledDate: "2026-09-19",
      scheduledTime: "12:00",
      precision: "DAY",
    });
    assert.equal(date?.toISOString(), "2026-09-18T15:00:00.000Z");
  });

  it("時刻の形式が壊れていても 0 時で受け止める", () => {
    const date = buildScheduledAt({
      scheduledDate: "2026-09-19",
      scheduledTime: "12時",
      precision: "EXACT",
    });
    assert.equal(date?.toISOString(), "2026-09-18T15:00:00.000Z");
  });

  it("日付の形式が違えば null（保存しない）", () => {
    assert.equal(
      buildScheduledAt({
        scheduledDate: "2026/09/19",
        scheduledTime: null,
        precision: "DAY",
      }),
      null,
    );
  });
});
