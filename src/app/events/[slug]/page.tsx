import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EventCard } from "@/components/EventCard";
import { CategoryBadge } from "@/components/EventCard";
import { MarketCta } from "@/components/MarketCta";
import { ViewTracker } from "@/components/ViewTracker";
import { getEventBySlug, listAllPublishedForSitemap, listRelated } from "@/lib/queries";
import { EventStatus, SchedulePrecision } from "@/lib/constants";
import { formatCountdown, formatSchedule } from "@/lib/datetime";
import { eventUrl, site } from "@/lib/site";
import { truncate } from "@/lib/text";

// 1イベント1ページ。SEO の主戦場なので静的生成 + ISR で配信する。
export const revalidate = 600;

export async function generateStaticParams() {
  const events = await listAllPublishedForSitemap();
  return events.slice(0, 500).map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventBySlug(decodeURIComponent(slug));
  if (!event || event.status !== EventStatus.PUBLISHED) {
    return { title: "イベントが見つかりません", robots: { index: false } };
  }

  const schedule = formatSchedule(event.scheduledAt, event.scheduledPrecision);
  const title = `${event.title}｜${schedule}`;
  const description = truncate(event.summary, 160);

  return {
    title,
    description,
    alternates: { canonical: `/events/${encodeURIComponent(event.slug)}` },
    openGraph: {
      type: "article",
      title,
      description,
      url: eventUrl(event.slug),
      siteName: site.name,
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = await getEventBySlug(decodeURIComponent(slug));

  if (!event || event.status === EventStatus.DRAFT) notFound();

  const related = await listRelated(event.id, event.categoryId, 4);
  const schedule = formatSchedule(event.scheduledAt, event.scheduledPrecision, {
    withWeekday: true,
  });
  const tags = event.tags.split(",").map((t) => t.trim()).filter(Boolean);

  const question =
    event.marketQuestion ?? `${event.title}の結果はどうなる？`;

  // schema.org の Event。検索結果でのリッチ表示を狙う。
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    description: event.summary,
    startDate:
      event.scheduledPrecision === SchedulePrecision.EXACT
        ? event.scheduledAt.toISOString()
        : event.scheduledAt.toISOString().slice(0, 10),
    eventStatus: event.isTentative
      ? "https://schema.org/EventScheduled"
      : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
    organizer: { "@type": "Organization", name: event.publisher },
    url: eventUrl(event.slug),
    isAccessibleForFree: true,
  };

  return (
    <>
      <ViewTracker eventId={event.id} />

      <nav aria-label="パンくず" className="mb-6 text-xs text-ink-500">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href="/" className="hover:text-ink-800">
              ホーム
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link href="/events" className="hover:text-ink-800">
              イベント
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link
              href={`/categories/${event.category.slug}`}
              className="hover:text-ink-800"
            >
              {event.category.name}
            </Link>
          </li>
        </ol>
      </nav>

      <article className="mb-12">
        <header className="mb-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <CategoryBadge
              name={event.category.name}
              colorToken={event.category.colorToken}
            />
            <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-xs font-semibold text-ink-600">
              {formatCountdown(event.scheduledAt)}
            </span>
          </div>

          <h1 className="mb-4 text-3xl leading-snug font-bold tracking-tight sm:text-4xl">
            {event.title}
          </h1>

          <dl className="grid gap-x-6 gap-y-2 rounded-xl border border-ink-200 bg-white p-4 text-sm sm:grid-cols-2">
            <div className="flex gap-2">
              <dt className="shrink-0 font-medium text-ink-500">発表予定</dt>
              <dd className="font-semibold">
                {schedule}
                {event.isTentative ? (
                  <span className="ml-1 font-normal text-ink-500">
                    （変更の可能性あり）
                  </span>
                ) : null}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 font-medium text-ink-500">発表主体</dt>
              <dd>{event.publisher}</dd>
            </div>
          </dl>
        </header>

        <p className="mb-6 text-lg leading-relaxed font-medium text-ink-800">
          {event.summary}
        </p>

        {/* 送客 CTA は本文の前後どちらからでも届くよう、要約直後に置く */}
        {event.marketUrl ? (
          <div className="mb-8">
            <MarketCta
              eventId={event.id}
              question={question}
              marketLabel={event.marketLabel}
            />
          </div>
        ) : (
          <div className="mb-8 rounded-xl border border-dashed border-ink-300 bg-white px-5 py-4">
            <p className="text-sm font-semibold text-ink-700">{question}</p>
            <p className="mt-1 text-xs text-ink-500">
              このイベントの予測市場は準備中です。
            </p>
          </div>
        )}

        {event.body ? (
          <div className="mb-8 space-y-4 leading-relaxed text-ink-800">
            {event.body.split(/\n{2,}/).map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
          </div>
        ) : null}

        <section className="mb-8 rounded-xl border border-ink-200 bg-white p-5">
          <h2 className="mb-2 text-sm font-bold text-ink-700">一次情報</h2>
          <p className="mb-3 text-xs leading-relaxed text-ink-500">
            掲載内容は下記の公式発表に基づいています。最新の情報は必ず一次情報でご確認ください。
          </p>
          <a
            href={`/api/track/click?e=${encodeURIComponent(event.id)}&t=SOURCE`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent-600 underline underline-offset-2 hover:text-accent-700"
          >
            {event.publisher}の公式ページを開く
            <span aria-hidden>↗</span>
          </a>
        </section>

        {tags.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <li
                key={tag}
                className="rounded-full bg-ink-100 px-2.5 py-1 text-xs text-ink-600"
              >
                #{tag}
              </li>
            ))}
          </ul>
        ) : null}
      </article>

      {related.length > 0 ? (
        <section>
          <h2 className="mb-4 text-xl font-bold tracking-tight">
            {event.category.name}の他のイベント
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {related.map((e) => (
              <EventCard key={e.id} event={e} />
            ))}
          </div>
        </section>
      ) : null}

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
    </>
  );
}
