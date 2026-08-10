import type { MetadataRoute } from "next";
import { listAllPublishedForSitemap, listCategoriesWithCounts } from "@/lib/queries";
import { absoluteUrl, eventPath } from "@/lib/site";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [events, categories] = await Promise.all([
    listAllPublishedForSitemap(),
    listCategoriesWithCounts(),
  ]);

  const now = new Date();

  return [
    {
      url: absoluteUrl("/"),
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: absoluteUrl("/events"),
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    ...categories.map((c) => ({
      url: absoluteUrl(`/categories/${c.slug}`),
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...events.map((e) => ({
      url: absoluteUrl(eventPath(e.slug)),
      lastModified: e.updatedAt,
      // 開催前は情報が更新されうるので daily、過ぎたものは monthly
      changeFrequency:
        e.scheduledAt > now ? ("daily" as const) : ("monthly" as const),
      priority: e.scheduledAt > now ? 0.7 : 0.4,
    })),
  ];
}
