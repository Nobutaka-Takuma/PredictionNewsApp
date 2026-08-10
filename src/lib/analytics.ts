import { createHash } from "node:crypto";
import { prisma } from "./db";
import { ClickTarget } from "./constants";
import { todayKey } from "./datetime";

/**
 * 送客トラッキング。
 * 「どのイベントページから予測市場リンクが踏まれたか」を自前で持つことで、
 * GA4 が使えない環境でも送客仮説を検証できるようにしている。
 */

/**
 * 訪問者の粗い識別子。IP と UA を日次ソルトでハッシュ化したもの。
 * 個人を特定する目的では使わず、翌日には別の値になるので追跡もできない。
 */
export function visitorHash(ip: string, userAgent: string): string {
  const salt = process.env.ANALYTICS_SALT ?? "dev-salt";
  return createHash("sha256")
    .update(`${salt}|${todayKey()}|${ip}|${userAgent}`)
    .digest("hex")
    .slice(0, 32);
}

export function clientIpFrom(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    headers.get("x-real-ip") ??
    "unknown"
  );
}

export interface RecordClickInput {
  eventId: string;
  target: string;
  referrer?: string | null;
  utmSource?: string | null;
  visitorHash?: string | null;
}

/** 外部リンククリックを記録し、集計カウンタも同時に更新する */
export async function recordClick(input: RecordClickInput): Promise<void> {
  const date = todayKey();
  const isMarket = input.target === ClickTarget.MARKET;

  await prisma.$transaction([
    prisma.clickEvent.create({
      data: {
        eventId: input.eventId,
        target: input.target,
        referrer: input.referrer ?? null,
        utmSource: input.utmSource ?? null,
        visitorHash: input.visitorHash ?? null,
      },
    }),
    prisma.event.update({
      where: { id: input.eventId },
      data: isMarket ? { marketClickCount: { increment: 1 } } : {},
    }),
    prisma.dailyStat.upsert({
      where: { date_eventId: { date, eventId: input.eventId } },
      create: {
        date,
        eventId: input.eventId,
        marketClicks: isMarket ? 1 : 0,
        sourceClicks: isMarket ? 0 : 1,
      },
      update: isMarket
        ? { marketClicks: { increment: 1 } }
        : { sourceClicks: { increment: 1 } },
    }),
  ]);
}

/** 詳細ページの表示を記録する（ISR と両立させるため fire-and-forget で呼ぶ） */
export async function recordView(eventId: string): Promise<void> {
  const date = todayKey();
  await prisma.$transaction([
    prisma.event.update({
      where: { id: eventId },
      data: { viewCount: { increment: 1 } },
    }),
    prisma.dailyStat.upsert({
      where: { date_eventId: { date, eventId } },
      create: { date, eventId, views: 1 },
      update: { views: { increment: 1 } },
    }),
  ]);
}

export interface FunnelRow {
  eventId: string;
  slug: string;
  title: string;
  categoryName: string;
  views: number;
  marketClicks: number;
  /** 送客率 = 予測市場クリック / PV */
  ctr: number;
  hasMarketUrl: boolean;
}

/**
 * 管理ダッシュボード用のファネル集計。
 * 検証したい3仮説（集客・送客・コンテンツ）をこの1テーブルで見る。
 */
export async function funnelByEvent(limit = 50): Promise<FunnelRow[]> {
  const events = await prisma.event.findMany({
    where: { status: "PUBLISHED" },
    include: { category: true },
    orderBy: { viewCount: "desc" },
    take: limit,
  });

  return events.map((e) => ({
    eventId: e.id,
    slug: e.slug,
    title: e.title,
    categoryName: e.category.name,
    views: e.viewCount,
    marketClicks: e.marketClickCount,
    ctr: e.viewCount > 0 ? e.marketClickCount / e.viewCount : 0,
    hasMarketUrl: Boolean(e.marketUrl),
  }));
}

/** カテゴリ別の集計。コンテンツ仮説（どのジャンルが刺さるか）の答え。 */
export async function funnelByCategory(): Promise<
  Array<{
    categoryName: string;
    slug: string;
    events: number;
    views: number;
    marketClicks: number;
    ctr: number;
  }>
> {
  const categories = await prisma.category.findMany({
    include: {
      events: {
        where: { status: "PUBLISHED" },
        select: { viewCount: true, marketClickCount: true },
      },
    },
    orderBy: { sortOrder: "asc" },
  });

  return categories.map((c) => {
    const views = c.events.reduce((sum, e) => sum + e.viewCount, 0);
    const clicks = c.events.reduce((sum, e) => sum + e.marketClickCount, 0);
    return {
      categoryName: c.name,
      slug: c.slug,
      events: c.events.length,
      views,
      marketClicks: clicks,
      ctr: views > 0 ? clicks / views : 0,
    };
  });
}

export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}
