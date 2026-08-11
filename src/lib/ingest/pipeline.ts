import { prisma } from "../db";
import {
  EventStatus,
  IngestStatus,
  SchedulePrecision,
  SourceKind,
} from "../constants";
import { jstDateKey, todayKey } from "../datetime";
import {
  DUPLICATE_SIMILARITY_THRESHOLD,
  buildDedupeKey,
  similarity,
  slugifyTitle,
  truncate,
  uniqueSlug,
} from "../text";
import {
  extractEvents,
  sanitizeExtractedEvent,
  type ExtractedEvent,
} from "../llm/extract";
import {
  contentHashOf,
  fetchArticleBody,
  fetchCalendarPage,
  fetchSourceItems,
  urlHash,
  type FetchedArticle,
} from "./fetchers";
import { windowLabel } from "./url-template";

export interface IngestOptions {
  /** 1ソースあたり処理する記事の上限。LLM コストの上限を握るためのつまみ。 */
  maxItemsPerSource?: number;
  /** 抜粋がこの長さ未満なら記事本文を取りに行く */
  minContentLength?: number;
  /** true なら DB に書き込まず、何が起きるかだけ返す */
  dryRun?: boolean;
  /** 特定ソースだけ回す */
  sourceId?: string;
  /** 特定種別だけ回す（例: 予定表だけ日次で回す） */
  kind?: string;
  /** 基準日時（テスト用） */
  now?: Date;
}

export interface IngestSummary {
  sources: number;
  itemsFetched: number;
  itemsExtracted: number;
  eventsCreated: number;
  eventsUpdated: number;
  duplicates: number;
  refusals: number;
  errors: string[];
}

const DEFAULT_MAX_ITEMS = Number(process.env.INGEST_MAX_ITEMS_PER_SOURCE ?? 25);

/** 予定表1ページから取り出すイベント数の上限 */
const CALENDAR_MAX_EVENTS = Number(process.env.INGEST_CALENDAR_MAX_EVENTS ?? 30);

type SourceRecord = Awaited<ReturnType<typeof prisma.source.findMany>>[number];
type CategoryMap = Map<string, { id: string; slug: string }>;

/**
 * 収集パイプライン本体。
 *
 *   ソース取得 → 既知分のスキップ → LLM で構造化 → 重複排除 → DRAFT で保存
 *
 * ソース種別で2経路に分かれる。
 *   RSS / HTML … 記事1件 = LLM 1回
 *   CALENDAR   … 予定表ページ1枚 = LLM 1回（数十件まとめて返る）
 *
 * 保存されたイベントは必ず DRAFT。公開は管理画面での人手の承認を通す。
 */
export async function runIngest(
  options: IngestOptions = {},
): Promise<IngestSummary> {
  const summary: IngestSummary = {
    sources: 0,
    itemsFetched: 0,
    itemsExtracted: 0,
    eventsCreated: 0,
    eventsUpdated: 0,
    duplicates: 0,
    refusals: 0,
    errors: [],
  };

  const sources = await prisma.source.findMany({
    where: {
      enabled: true,
      ...(options.sourceId ? { id: options.sourceId } : {}),
      // 種別指定が無いときは MANUAL 以外すべて
      kind: options.kind ?? { not: SourceKind.MANUAL },
    },
  });

  const categories = await prisma.category.findMany();
  if (categories.length === 0) {
    throw new Error(
      "カテゴリが未登録です。先に `npm run db:seed` を実行してください。",
    );
  }
  const categoryBySlug: CategoryMap = new Map(
    categories.map((c) => [c.slug, c]),
  );

  for (const source of sources) {
    summary.sources++;
    const run = options.dryRun
      ? null
      : await prisma.ingestRun.create({
          data: { sourceId: source.id, status: IngestStatus.RUNNING },
        });

    const runStats = {
      itemsFetched: 0,
      itemsExtracted: 0,
      eventsCreated: 0,
      eventsUpdated: 0,
      duplicates: 0,
    };
    const logLines: string[] = [];

    try {
      if (source.kind === SourceKind.CALENDAR) {
        await ingestCalendarSource({
          source,
          categoryBySlug,
          options,
          summary,
          runStats,
          logLines,
        });
      } else {
        await ingestArticleSource({
          source,
          categoryBySlug,
          options,
          summary,
          runStats,
          logLines,
        });
      }

      if (!options.dryRun && run) {
        await prisma.ingestRun.update({
          where: { id: run.id },
          data: {
            ...runStats,
            status: IngestStatus.SUCCESS,
            finishedAt: new Date(),
            log: logLines.join("\n").slice(0, 20_000),
          },
        });
        await prisma.source.update({
          where: { id: source.id },
          data: { lastFetchedAt: new Date(), lastError: null },
        });
      }
    } catch (err) {
      const message = `source error (${source.name}): ${errorMessage(err)}`;
      summary.errors.push(message);
      if (!options.dryRun && run) {
        await prisma.ingestRun.update({
          where: { id: run.id },
          data: {
            ...runStats,
            status: IngestStatus.FAILED,
            finishedAt: new Date(),
            error: truncate(errorMessage(err), 1000),
            log: logLines.join("\n").slice(0, 20_000),
          },
        });
        await prisma.source.update({
          where: { id: source.id },
          data: {
            lastFetchedAt: new Date(),
            lastError: truncate(errorMessage(err), 500),
          },
        });
      }
    }
  }

  return summary;
}

interface SourceRunContext {
  source: SourceRecord;
  categoryBySlug: CategoryMap;
  options: IngestOptions;
  summary: IngestSummary;
  runStats: {
    itemsFetched: number;
    itemsExtracted: number;
    eventsCreated: number;
    eventsUpdated: number;
    duplicates: number;
  };
  logLines: string[];
}

/* -------------------------------------------------- RSS / HTML（記事） */

async function ingestArticleSource(ctx: SourceRunContext): Promise<void> {
  const { source, categoryBySlug, options, summary, runStats, logLines } = ctx;
  const maxItems = options.maxItemsPerSource ?? DEFAULT_MAX_ITEMS;
  const minContentLength = options.minContentLength ?? 400;

  const items = (await fetchSourceItems(source)).slice(0, maxItems);
  runStats.itemsFetched = items.length;
  summary.itemsFetched += items.length;

  for (const item of items) {
    try {
      const outcome = await processArticle({
        item,
        source,
        categoryBySlug,
        minContentLength,
        dryRun: options.dryRun ?? false,
        now: options.now,
      });

      if (outcome.skipped) {
        logLines.push(`skip: ${item.title} (${outcome.reason})`);
        continue;
      }
      if (outcome.refused) {
        summary.refusals++;
        logLines.push(`refused: ${item.title}`);
        continue;
      }

      runStats.itemsExtracted++;
      runStats.eventsCreated += outcome.created;
      runStats.eventsUpdated += outcome.updated;
      runStats.duplicates += outcome.duplicates;
      summary.itemsExtracted++;
      summary.eventsCreated += outcome.created;
      summary.eventsUpdated += outcome.updated;
      summary.duplicates += outcome.duplicates;
      logLines.push(
        `ok: ${item.title} → +${outcome.created} / ~${outcome.updated} / dup${outcome.duplicates}`,
      );
    } catch (err) {
      const message = `item error (${item.url}): ${errorMessage(err)}`;
      summary.errors.push(message);
      logLines.push(message);
    }
  }
}

/* ------------------------------------------------------ CALENDAR（予定表） */

/**
 * 予定表ソースを1ページ取得して、まとめて1回だけ LLM に渡す。
 *
 * 行ごとに呼ぶと e-Stat の2週間分で数十回になり、記事収集の何倍もの
 * コストがかかる。ページ全体を1回で処理するのがこの経路の要点。
 */
async function ingestCalendarSource(ctx: SourceRunContext): Promise<void> {
  const { source, categoryBySlug, options, summary, runStats, logLines } = ctx;

  const page = await fetchCalendarPage(
    {
      url: source.url,
      contentSelector: source.contentSelector,
      windowDays: source.windowDays,
    },
    options.now,
  );

  runStats.itemsFetched = 1;
  summary.itemsFetched += 1;

  if (page.text.length < 50) {
    logLines.push(
      `skip: ${page.url} (本文が取れませんでした。contentSelector の見直しが必要かもしれません)`,
    );
    return;
  }

  const pageHash = contentHashOf(page.title, page.text);
  // テンプレート展開前の URL をキーにする。展開後は日付が入って毎日変わるため、
  // それをキーにすると「内容が同じでも毎日 LLM を呼ぶ」ことになる。
  const ledgerKey = urlHash(source.url);
  const existing = await prisma.fetchedItem.findUnique({
    where: { urlHash: ledgerKey },
  });

  if (existing?.processedAt && existing.contentHash === pageHash) {
    if (!options.dryRun) {
      await prisma.fetchedItem.update({
        where: { urlHash: ledgerKey },
        data: { lastSeenAt: new Date() },
      });
    }
    logLines.push(`skip: ${page.url} (前回から内容に変化なし)`);
    return;
  }

  const today = todayKey();
  const outcome = await extractEvents({
    title: page.title,
    content: page.text,
    url: page.url,
    sourcePublisher: source.publisher,
    today,
    inputKind: "calendar",
    window: windowLabel({ windowDays: source.windowDays, now: options.now }),
    maxEvents: CALENDAR_MAX_EVENTS,
  });

  if (outcome.refused) {
    summary.refusals++;
    logLines.push(`refused: ${page.url}`);
    return;
  }

  const result = outcome.result;
  if (!result || !result.containsFutureEvent || result.events.length === 0) {
    if (!options.dryRun) {
      await upsertFetchedItem({
        ledgerKey,
        url: page.url,
        sourceId: source.id,
        title: page.title,
        contentHash: pageHash,
        eventsProduced: 0,
        skipReason: result?.reason ?? "no future event",
      });
    }
    logLines.push(`skip: ${page.url} (${result?.reason ?? "予定なし"})`);
    return;
  }

  const persisted = await persistExtractedEvents({
    events: result.events,
    source,
    categoryBySlug,
    primaryUrl: page.url,
    contentHash: pageHash,
    model: outcome.model,
    raw: outcome.raw,
    today,
    dryRun: options.dryRun ?? false,
  });

  runStats.itemsExtracted++;
  runStats.eventsCreated += persisted.created;
  runStats.eventsUpdated += persisted.updated;
  runStats.duplicates += persisted.duplicates;
  summary.itemsExtracted++;
  summary.eventsCreated += persisted.created;
  summary.eventsUpdated += persisted.updated;
  summary.duplicates += persisted.duplicates;

  if (!options.dryRun) {
    await upsertFetchedItem({
      ledgerKey,
      url: page.url,
      sourceId: source.id,
      title: page.title,
      contentHash: pageHash,
      eventsProduced: persisted.created,
      skipReason: null,
    });
  }

  logLines.push(
    `ok: ${page.url} → 抽出${result.events.length} / 新規${persisted.created} / 更新${persisted.updated} / 重複${persisted.duplicates}`,
  );
}

/* ------------------------------------------------------------ 記事1件の処理 */

interface ProcessArticleArgs {
  item: FetchedArticle;
  source: SourceRecord;
  categoryBySlug: CategoryMap;
  minContentLength: number;
  dryRun: boolean;
  now?: Date;
}

interface ProcessResult {
  skipped: boolean;
  reason?: string;
  refused: boolean;
  created: number;
  updated: number;
  duplicates: number;
}

async function processArticle(args: ProcessArticleArgs): Promise<ProcessResult> {
  const { item, source, categoryBySlug, minContentLength, dryRun } = args;
  const empty: ProcessResult = {
    skipped: false,
    refused: false,
    created: 0,
    updated: 0,
    duplicates: 0,
  };

  const ledgerKey = urlHash(item.url);

  // 抜粋が薄いときだけ本文を取りに行く（相手サーバへの負荷とコストを抑える）
  let content = item.content;
  if (content.length < minContentLength) {
    try {
      content = await fetchArticleBody(item.url);
    } catch {
      // 本文が取れなくても抜粋だけで抽出を試みる
    }
  }

  const cHash = contentHashOf(item.title, content);

  const existing = await prisma.fetchedItem.findUnique({
    where: { urlHash: ledgerKey },
  });

  // 内容が変わっていない既処理記事は LLM を呼ばずに終える
  if (existing?.processedAt && existing.contentHash === cHash) {
    if (!dryRun) {
      await prisma.fetchedItem.update({
        where: { urlHash: ledgerKey },
        data: { lastSeenAt: new Date() },
      });
    }
    return { ...empty, skipped: true, reason: "already processed" };
  }

  const today = todayKey();
  const outcome = await extractEvents({
    title: item.title,
    content,
    url: item.url,
    sourcePublisher: source.publisher,
    publishedAt: item.publishedAt,
    today,
    inputKind: "article",
  });

  if (outcome.refused) return { ...empty, refused: true };

  const result = outcome.result;
  if (!result || !result.containsFutureEvent || result.events.length === 0) {
    if (!dryRun) {
      await upsertFetchedItem({
        ledgerKey,
        url: item.url,
        sourceId: source.id,
        title: item.title,
        contentHash: cHash,
        eventsProduced: 0,
        skipReason: result?.reason ?? "no future event",
      });
    }
    return {
      ...empty,
      skipped: true,
      reason: result?.reason ?? "no future event",
    };
  }

  const persisted = await persistExtractedEvents({
    events: result.events,
    source,
    categoryBySlug,
    primaryUrl: item.url,
    contentHash: cHash,
    model: outcome.model,
    raw: outcome.raw,
    today,
    dryRun,
  });

  if (!dryRun) {
    await upsertFetchedItem({
      ledgerKey,
      url: item.url,
      sourceId: source.id,
      title: item.title,
      contentHash: cHash,
      eventsProduced: persisted.created,
      skipReason: null,
    });
  }

  return { ...empty, ...persisted };
}

/* --------------------------------------------------- 抽出結果の共通保存処理 */

interface PersistArgs {
  events: ExtractedEvent[];
  source: SourceRecord;
  categoryBySlug: CategoryMap;
  /** 一次情報として表示する URL */
  primaryUrl: string;
  contentHash: string;
  model: string;
  raw: string | null;
  today: string;
  dryRun: boolean;
}

/**
 * 抽出済みイベントを DRAFT として保存する。
 * 記事経路と予定表経路で共通。重複排除もここに集約している。
 */
async function persistExtractedEvents(args: PersistArgs): Promise<{
  created: number;
  updated: number;
  duplicates: number;
}> {
  const { source, categoryBySlug, primaryUrl, contentHash, today, dryRun } =
    args;

  let created = 0;
  let updated = 0;
  let duplicates = 0;

  for (const rawEvent of args.events) {
    const event = sanitizeExtractedEvent(rawEvent);
    const scheduledAt = buildScheduledAt(event);
    if (!scheduledAt) continue;

    // 過去日は保存しない（LLM が取りこぼした場合の最終防衛線）
    if (jstDateKey(scheduledAt) < today) continue;

    const category =
      categoryBySlug.get(event.categorySlug) ??
      (source.defaultCategorySlug
        ? categoryBySlug.get(source.defaultCategorySlug)
        : undefined);
    if (!category) continue;

    const dateKey = jstDateKey(scheduledAt);
    const dedupeKey = buildDedupeKey({
      publisher: event.publisher,
      title: event.title,
      dateKey,
    });

    if (dryRun) {
      created++;
      continue;
    }

    const exact = await prisma.event.findUnique({ where: { dedupeKey } });
    if (exact) {
      // 既知イベント。一次情報URLが空なら補完する程度に留め、人手の編集は壊さない。
      await prisma.event.update({
        where: { id: exact.id },
        data: {
          primaryUrl: exact.primaryUrl || primaryUrl,
          contentHash,
        },
      });
      updated++;
      continue;
    }

    // 同日・同発表主体の中に表現違いの同一イベントがないか確認する
    const near = await findNearDuplicate({
      publisher: event.publisher,
      title: event.title,
      scheduledAt,
    });
    if (near) {
      duplicates++;
      continue;
    }

    const slug = await uniqueSlug(
      slugifyTitle(event.title, dateKey),
      async (candidate) =>
        (await prisma.event.count({ where: { slug: candidate } })) > 0,
    );

    const body = event.body.trim();

    await prisma.event.create({
      data: {
        slug,
        title: truncate(event.title, 120),
        summary: truncate(event.summary, 200),
        body: body.length > 0 ? body : null,
        scheduledAt,
        scheduledPrecision: event.precision,
        isTentative: event.isTentative,
        publisher: event.publisher,
        primaryUrl,
        marketQuestion: event.marketQuestion,
        status: EventStatus.DRAFT,
        importance: event.importance,
        tags: event.tags.join(","),
        dedupeKey,
        contentHash,
        extractionModel: args.model,
        extractionConfidence: event.confidence,
        extractionRaw: args.raw?.slice(0, 20_000),
        categoryId: category.id,
        sourceId: source.id,
      },
    });
    created++;
  }

  return { created, updated, duplicates };
}

async function upsertFetchedItem(data: {
  ledgerKey: string;
  url: string;
  sourceId: string;
  title: string;
  contentHash: string;
  eventsProduced: number;
  skipReason: string | null;
}) {
  await prisma.fetchedItem.upsert({
    where: { urlHash: data.ledgerKey },
    create: {
      urlHash: data.ledgerKey,
      url: data.url,
      sourceId: data.sourceId,
      title: truncate(data.title, 300),
      contentHash: data.contentHash,
      processedAt: new Date(),
      eventsProduced: data.eventsProduced,
      skipReason: data.skipReason,
    },
    update: {
      url: data.url,
      contentHash: data.contentHash,
      processedAt: new Date(),
      eventsProduced: data.eventsProduced,
      skipReason: data.skipReason,
    },
  });
}

/**
 * ハッシュ一致では拾えない近似重複を探す。
 * 同じ発表主体・前後3日の範囲だけを見て、タイトル類似度で判定する。
 */
async function findNearDuplicate(params: {
  publisher: string;
  title: string;
  scheduledAt: Date;
}): Promise<{ id: string; title: string } | null> {
  const windowMs = 3 * 86_400_000;
  const candidates = await prisma.event.findMany({
    where: {
      publisher: params.publisher,
      scheduledAt: {
        gte: new Date(params.scheduledAt.getTime() - windowMs),
        lte: new Date(params.scheduledAt.getTime() + windowMs),
      },
    },
    select: { id: true, title: true },
    take: 50,
  });

  for (const candidate of candidates) {
    if (
      similarity(candidate.title, params.title) >=
      DUPLICATE_SIMILARITY_THRESHOLD
    ) {
      return candidate;
    }
  }
  return null;
}

/** LLM が返した日付＋時刻を JST として解釈し、UTC の Date に変換する */
export function buildScheduledAt(event: {
  scheduledDate: string;
  scheduledTime: string | null;
  precision: string;
}): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event.scheduledDate)) return null;

  const time =
    event.precision === SchedulePrecision.EXACT && event.scheduledTime
      ? /^\d{2}:\d{2}$/.test(event.scheduledTime)
        ? event.scheduledTime
        : "00:00"
      : "00:00";

  // JST は UTC+9 固定
  const date = new Date(`${event.scheduledDate}T${time}:00+09:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
