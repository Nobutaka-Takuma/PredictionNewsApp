import { prisma } from "../db";
import {
  EventStatus,
  IngestStatus,
  SchedulePrecision,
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
  fetchSourceItems,
  urlHash,
  type FetchedArticle,
} from "./fetchers";

export interface IngestOptions {
  /** 1ソースあたり処理する記事の上限。LLM コストの上限を握るためのつまみ。 */
  maxItemsPerSource?: number;
  /** 抜粋がこの長さ未満なら記事本文を取りに行く */
  minContentLength?: number;
  /** true なら DB に書き込まず、何が起きるかだけ返す */
  dryRun?: boolean;
  /** 特定ソースだけ回す */
  sourceId?: string;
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

/**
 * 収集パイプライン本体。
 *
 *   ソース一覧取得 → 既知記事のスキップ → LLM で構造化 → 重複排除 → DRAFT で保存
 *
 * 保存されたイベントは必ず DRAFT。公開は管理画面での人手の承認を通す。
 */
export async function runIngest(
  options: IngestOptions = {},
): Promise<IngestSummary> {
  const maxItems = options.maxItemsPerSource ?? DEFAULT_MAX_ITEMS;
  const minContentLength = options.minContentLength ?? 400;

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
      kind: { not: "MANUAL" },
    },
  });

  const categories = await prisma.category.findMany();
  const categoryBySlug = new Map(categories.map((c) => [c.slug, c]));
  if (categories.length === 0) {
    throw new Error(
      "カテゴリが未登録です。先に `npm run db:seed` を実行してください。",
    );
  }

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
      const items = (await fetchSourceItems(source)).slice(0, maxItems);
      runStats.itemsFetched = items.length;
      summary.itemsFetched += items.length;

      for (const item of items) {
        try {
          const outcome = await processItem({
            item,
            source,
            categoryBySlug,
            minContentLength,
            dryRun: options.dryRun ?? false,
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
          const msg = `item error (${item.url}): ${errorMessage(err)}`;
          summary.errors.push(msg);
          logLines.push(msg);
        }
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
      const msg = `source error (${source.name}): ${errorMessage(err)}`;
      summary.errors.push(msg);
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

interface ProcessItemArgs {
  item: FetchedArticle;
  source: {
    id: string;
    publisher: string;
    defaultCategorySlug: string | null;
  };
  categoryBySlug: Map<string, { id: string; slug: string }>;
  minContentLength: number;
  dryRun: boolean;
}

interface ProcessItemResult {
  skipped: boolean;
  reason?: string;
  refused: boolean;
  created: number;
  updated: number;
  duplicates: number;
}

async function processItem(args: ProcessItemArgs): Promise<ProcessItemResult> {
  const { item, source, categoryBySlug, minContentLength, dryRun } = args;
  const empty: ProcessItemResult = {
    skipped: false,
    refused: false,
    created: 0,
    updated: 0,
    duplicates: 0,
  };

  const uHash = urlHash(item.url);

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
    where: { urlHash: uHash },
  });

  // 内容が変わっていない既処理記事は LLM を呼ばずに終える
  if (existing?.processedAt && existing.contentHash === cHash) {
    if (!dryRun) {
      await prisma.fetchedItem.update({
        where: { urlHash: uHash },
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
  });

  if (outcome.refused) {
    return { ...empty, refused: true };
  }

  const result = outcome.result;
  if (!result || !result.containsFutureEvent || result.events.length === 0) {
    if (!dryRun) {
      await upsertFetchedItem({
        uHash,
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

  let created = 0;
  let updated = 0;
  let duplicates = 0;

  for (const rawEvent of result.events) {
    const event = sanitizeExtractedEvent(rawEvent);
    const scheduledAt = buildScheduledAt(event);
    if (!scheduledAt) {
      duplicates += 0;
      continue;
    }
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
          primaryUrl: exact.primaryUrl || item.url,
          contentHash: cHash,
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

    await prisma.event.create({
      data: {
        slug,
        title: truncate(event.title, 120),
        summary: truncate(event.summary, 200),
        body: event.body,
        scheduledAt,
        scheduledPrecision: event.precision,
        isTentative: event.isTentative,
        publisher: event.publisher,
        primaryUrl: item.url,
        marketQuestion: event.marketQuestion,
        status: EventStatus.DRAFT,
        importance: event.importance,
        tags: event.tags.join(","),
        dedupeKey,
        contentHash: cHash,
        extractionModel: outcome.model,
        extractionConfidence: event.confidence,
        extractionRaw: outcome.raw?.slice(0, 20_000),
        categoryId: category.id,
        sourceId: source.id,
      },
    });
    created++;
  }

  if (!dryRun) {
    await upsertFetchedItem({
      uHash,
      url: item.url,
      sourceId: source.id,
      title: item.title,
      contentHash: cHash,
      eventsProduced: created,
      skipReason: null,
    });
  }

  return { ...empty, created, updated, duplicates };
}

async function upsertFetchedItem(data: {
  uHash: string;
  url: string;
  sourceId: string;
  title: string;
  contentHash: string;
  eventsProduced: number;
  skipReason: string | null;
}) {
  await prisma.fetchedItem.upsert({
    where: { urlHash: data.uHash },
    create: {
      urlHash: data.uHash,
      url: data.url,
      sourceId: data.sourceId,
      title: truncate(data.title, 300),
      contentHash: data.contentHash,
      processedAt: new Date(),
      eventsProduced: data.eventsProduced,
      skipReason: data.skipReason,
    },
    update: {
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

  for (const c of candidates) {
    if (similarity(c.title, params.title) >= DUPLICATE_SIMILARITY_THRESHOLD) {
      return c;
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
