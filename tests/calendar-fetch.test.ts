import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import {
  fetchCalendarPage,
  htmlToStructuredText,
} from "../src/lib/ingest/fetchers";

const PORT = 43_122;
const BASE = `http://127.0.0.1:${PORT}`;

/**
 * e-Stat や ESRI の公表予定ページを模したフィクスチャ。
 * 予定表は「表」で提供されるのが普通で、列の対応が崩れると
 * どの日付がどの統計のものか分からなくなる。そこを検証する。
 */
const CALENDAR_HTML = `<html><head><title>公表予定一覧 | テスト</title></head><body>
<nav>グローバルナビ ホーム 統計 お問い合わせ</nav>
<main>
  <h1>公表予定</h1>
  <table>
    <tr><th>公表予定日</th><th>時刻</th><th>統計名</th><th>担当府省</th></tr>
    <tr><td>2026年9月19日</td><td>8:30</td><td>消費者物価指数</td><td>総務省</td></tr>
    <tr><td>2026年9月24日</td><td>8:50</td><td>機械受注統計調査</td><td>内閣府</td></tr>
    <tr><td>2026年10月1日</td><td>14:00</td><td>景気動向指数</td><td>内閣府</td></tr>
  </table>
  <ul>
    <li>注: 日程は変更されることがあります</li>
  </ul>
</main>
<footer>Copyright テスト政府統計</footer>
</body></html>`;

let server: Server;

before(async () => {
  server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(CALENDAR_HTML);
  });
  await new Promise<void>((resolve) => server.listen(PORT, "127.0.0.1", resolve));
});

after(() => {
  server.close();
});

describe("htmlToStructuredText", () => {
  const text = () => htmlToStructuredText(CALENDAR_HTML);

  it("表の行をパイプ区切りにして列の対応を保つ", () => {
    assert.ok(
      text().includes("2026年9月19日 | 8:30 | 消費者物価指数 | 総務省"),
      text(),
    );
  });

  it("すべての行が1行ずつになる", () => {
    const lines = text().split("\n");
    assert.ok(lines.includes("2026年9月24日 | 8:50 | 機械受注統計調査 | 内閣府"));
    assert.ok(lines.includes("2026年10月1日 | 14:00 | 景気動向指数 | 内閣府"));
  });

  it("見出し行（th）も残す", () => {
    assert.ok(text().includes("公表予定日 | 時刻 | 統計名 | 担当府省"));
  });

  it("ナビとフッターは落とす（トークンの無駄と誤抽出を防ぐ）", () => {
    assert.ok(!text().includes("グローバルナビ"));
    assert.ok(!text().includes("Copyright"));
  });

  it("箇条書きは改行を保つ", () => {
    assert.ok(text().includes("注: 日程は変更されることがあります"));
  });

  it("contentSelector で領域を絞り込める", () => {
    const scoped = htmlToStructuredText(CALENDAR_HTML, "table");
    assert.ok(scoped.includes("消費者物価指数"));
    // 表の外にある注記や見出しは入らない
    assert.ok(!scoped.includes("日程は変更されることがあります"));
  });

  it("セレクタが外れても本文にフォールバックする", () => {
    const scoped = htmlToStructuredText(CALENDAR_HTML, ".does-not-exist");
    assert.ok(scoped.includes("消費者物価指数"));
  });
});

describe("fetchCalendarPage", () => {
  it("URLテンプレートを展開して取得し、ページ名と構造化テキストを返す", async () => {
    const page = await fetchCalendarPage(
      {
        url: `${BASE}/release-calendar?start={{start.date}}&end={{end.date}}`,
        contentSelector: null,
        windowDays: 14,
      },
      new Date("2026-09-19T03:00:00.000Z"),
    );

    assert.equal(
      page.url,
      `${BASE}/release-calendar?start=2026-09-19&end=2026-10-03`,
    );
    assert.equal(page.title, "公表予定一覧 | テスト");
    assert.ok(page.text.includes("消費者物価指数 | 総務省"));
  });

  it("テンプレートが無いURLはそのまま取得する", async () => {
    const page = await fetchCalendarPage(
      { url: `${BASE}/static.html`, contentSelector: null, windowDays: 30 },
      new Date("2026-09-19T03:00:00.000Z"),
    );
    assert.equal(page.url, `${BASE}/static.html`);
  });
});
