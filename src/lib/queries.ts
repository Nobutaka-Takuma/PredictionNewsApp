import { prisma } from "./db";
import { EventStatus } from "./constants";
import { jstDateKey } from "./datetime";

/** 公開ページに出す条件。DRAFT と過去イベントは出さない。 */
function publishedFilter(now: Date = new Date()) {
  return {
    status: EventStatus.PUBLISHED,
    // その日のうちは表示し続けたいので JST の当日0時を基準にする
    scheduledAt: { gte: new Date(`${jstDateKey(now)}T00:00:00+09:00`) },
  };
}

const cardSelect = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  scheduledAt: true,
  scheduledPrecision: true,
  isTentative: true,
  publisher: true,
  importance: true,
  marketUrl: true,
  category: { select: { name: true, slug: true, colorToken: true } },
} as const;

export async function listUpcomingEvents(options: {
  categorySlug?: string;
  take?: number;
  skip?: number;
} = {}) {
  return prisma.event.findMany({
    where: {
      ...publishedFilter(),
      ...(options.categorySlug
        ? { category: { slug: options.categorySlug } }
        : {}),
    },
    select: cardSelect,
    orderBy: [{ scheduledAt: "asc" }, { importance: "desc" }],
    take: options.take ?? 30,
    skip: options.skip ?? 0,
  });
}

export async function countUpcomingEvents(categorySlug?: string) {
  return prisma.event.count({
    where: {
      ...publishedFilter(),
      ...(categorySlug ? { category: { slug: categorySlug } } : {}),
    },
  });
}

/** トップの「今週何があるか」 */
export async function listThisWeek(days = 7) {
  const now = new Date();
  const until = new Date(now.getTime() + days * 86_400_000);
  return prisma.event.findMany({
    where: {
      ...publishedFilter(now),
      scheduledAt: {
        gte: new Date(`${jstDateKey(now)}T00:00:00+09:00`),
        lte: until,
      },
    },
    select: cardSelect,
    orderBy: [{ scheduledAt: "asc" }, { importance: "desc" }],
    take: 12,
  });
}

/** 注目イベント（重要度が高く、予測市場が紐付いているものを優先） */
export async function listFeatured(take = 4) {
  return prisma.event.findMany({
    where: { ...publishedFilter(), importance: { gte: 4 } },
    select: cardSelect,
    orderBy: [{ marketUrl: { sort: "desc", nulls: "last" } }, { scheduledAt: "asc" }],
    take,
  });
}

export async function getEventBySlug(slug: string) {
  return prisma.event.findUnique({
    where: { slug },
    include: { category: true, source: { select: { name: true } } },
  });
}

/** 同じカテゴリの近接イベント（回遊導線） */
export async function listRelated(
  eventId: string,
  categoryId: string,
  take = 4,
) {
  return prisma.event.findMany({
    where: {
      ...publishedFilter(),
      categoryId,
      id: { not: eventId },
    },
    select: cardSelect,
    orderBy: { scheduledAt: "asc" },
    take,
  });
}

export async function getCategoryBySlug(slug: string) {
  return prisma.category.findUnique({ where: { slug } });
}

export async function listCategoriesWithCounts() {
  const categories = await prisma.category.findMany({
    orderBy: { sortOrder: "asc" },
  });
  const counts = await Promise.all(
    categories.map((c) => countUpcomingEvents(c.slug)),
  );
  return categories.map((c, i) => ({ ...c, upcomingCount: counts[i]! }));
}

/** sitemap 用: 公開中の全イベント（過去分も URL は生かす） */
export async function listAllPublishedForSitemap() {
  return prisma.event.findMany({
    where: { status: EventStatus.PUBLISHED },
    select: { slug: true, updatedAt: true, scheduledAt: true },
    orderBy: { scheduledAt: "desc" },
    take: 5000,
  });
}
