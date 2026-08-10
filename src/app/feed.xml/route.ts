import { listUpcomingEvents } from "@/lib/queries";
import { formatSchedule } from "@/lib/datetime";
import { absoluteUrl, eventPath, site } from "@/lib/site";

export const revalidate = 900;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** 直近の予定を配信する RSS。ニュースアグリゲータからの流入導線。 */
export async function GET() {
  const events = await listUpcomingEvents({ take: 50 });

  const items = events
    .map((event) => {
      const url = absoluteUrl(eventPath(event.slug));
      const schedule = formatSchedule(
        event.scheduledAt,
        event.scheduledPrecision,
      );
      return `    <item>
      <title>${escapeXml(`${event.title}（${schedule}）`)}</title>
      <link>${escapeXml(url)}</link>
      <guid isPermaLink="true">${escapeXml(url)}</guid>
      <category>${escapeXml(event.category.name)}</category>
      <pubDate>${event.scheduledAt.toUTCString()}</pubDate>
      <description>${escapeXml(event.summary)}</description>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(site.name)}</title>
    <link>${escapeXml(site.url)}</link>
    <description>${escapeXml(site.description)}</description>
    <language>ja</language>
    <atom:link href="${escapeXml(absoluteUrl("/feed.xml"))}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "public, max-age=900, s-maxage=900",
    },
  });
}
