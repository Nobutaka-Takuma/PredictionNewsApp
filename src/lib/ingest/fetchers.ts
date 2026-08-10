import Parser from "rss-parser";
import * as cheerio from "cheerio";
import { normalizeText, sha256, truncate } from "../text";
import { SourceKind } from "../constants";

/** クローラの名乗り。運用者の連絡先を入れておくと相手先に迷惑をかけにくい。 */
const USER_AGENT =
  process.env.CRAWLER_USER_AGENT ??
  "FutureEventsBot/0.1 (+https://example.com/about; contact@example.com)";

const FETCH_TIMEOUT_MS = 20_000;

export interface FetchedArticle {
  title: string;
  url: string;
  /** 一覧から取れた抜粋、または本文取得後の全文 */
  content: string;
  publishedAt: Date | null;
}

async function httpGet(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/xml" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// 取得は必ず httpGet(fetch) を通す。
// rss-parser 内蔵の HTTP クライアントは Node の http/https を直接叩くため、
// プロキシ配下やタイムアウト制御で挙動が揃わない。パースだけ任せる。
const rssParser = new Parser();

/** RSS / Atom フィードから記事一覧を取る */
export async function fetchRssItems(feedUrl: string): Promise<FetchedArticle[]> {
  const xml = await httpGet(feedUrl);
  const feed = await rssParser.parseString(xml);
  return (feed.items ?? [])
    .map((item) => {
      const url = item.link?.trim();
      const title = normalizeText(item.title ?? "");
      if (!url || !title) return null;
      const content = normalizeText(
        item.contentSnippet ?? item.content ?? item.summary ?? "",
      );
      const publishedAt = item.isoDate
        ? new Date(item.isoDate)
        : item.pubDate
          ? new Date(item.pubDate)
          : null;
      return {
        title,
        url,
        content,
        publishedAt:
          publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : null,
      } satisfies FetchedArticle;
    })
    .filter((x): x is FetchedArticle => x !== null);
}

/**
 * HTML の一覧ページから記事リンクを取る。
 * RSS を出していない官公庁・IR ページ向け。
 */
export async function fetchHtmlItems(
  pageUrl: string,
  itemSelector: string,
  linkSelector?: string | null,
): Promise<FetchedArticle[]> {
  const html = await httpGet(pageUrl);
  const $ = cheerio.load(html);
  const base = new URL(pageUrl);
  const results: FetchedArticle[] = [];

  $(itemSelector).each((_, el) => {
    const node = $(el);
    const anchor = linkSelector ? node.find(linkSelector).first() : node.is("a") ? node : node.find("a").first();
    const href = anchor.attr("href");
    if (!href) return;

    let absolute: string;
    try {
      absolute = new URL(href, base).toString();
    } catch {
      return;
    }

    const title = normalizeText(anchor.text() || node.text());
    if (!title) return;

    // 一覧行に日付が併記されているケースを拾う
    const dateText = node.text().match(/(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})/);
    const publishedAt = dateText
      ? new Date(
          Date.UTC(
            Number(dateText[1]),
            Number(dateText[2]) - 1,
            Number(dateText[3]),
          ),
        )
      : null;

    results.push({
      title: truncate(title, 200),
      url: absolute,
      content: normalizeText(node.text()),
      publishedAt,
    });
  });

  // 同一 URL の重複を落とす
  const seen = new Set<string>();
  return results.filter((r) => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });
}

/** 記事ページ本文をざっくり抽出する（抜粋が短すぎる場合の補強） */
export async function fetchArticleBody(url: string): Promise<string> {
  const html = await httpGet(url);
  const $ = cheerio.load(html);
  $("script, style, nav, header, footer, aside, noscript, iframe, form").remove();

  // よくある本文コンテナを優先し、無ければ body 全体にフォールバック
  const candidates = [
    "article",
    "main",
    "[role=main]",
    "#main",
    ".article-body",
    ".entry-content",
    ".content",
  ];
  for (const sel of candidates) {
    const text = normalizeText($(sel).first().text());
    if (text.length > 200) return truncate(text, 20_000);
  }
  return truncate(normalizeText($("body").text()), 20_000);
}

export interface SourceLike {
  kind: string;
  url: string;
  itemSelector: string | null;
  linkSelector: string | null;
}

/** ソース種別に応じて一覧を取得する */
export async function fetchSourceItems(
  source: SourceLike,
): Promise<FetchedArticle[]> {
  switch (source.kind) {
    case SourceKind.RSS:
      return fetchRssItems(source.url);
    case SourceKind.HTML:
      if (!source.itemSelector) {
        throw new Error(
          `HTML ソース ${source.url} に itemSelector が設定されていません`,
        );
      }
      return fetchHtmlItems(source.url, source.itemSelector, source.linkSelector);
    case SourceKind.MANUAL:
      return [];
    default:
      throw new Error(`未知のソース種別: ${source.kind}`);
  }
}

export function urlHash(url: string): string {
  // クエリのトラッキングパラメータを落としてから正規化する
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^utm_|^fbclid$|^gclid$/.test(key)) u.searchParams.delete(key);
    }
    u.hash = "";
    return sha256(u.toString());
  } catch {
    return sha256(url);
  }
}

export function contentHashOf(title: string, content: string): string {
  return sha256(`${normalizeText(title)}\n${normalizeText(content)}`);
}
