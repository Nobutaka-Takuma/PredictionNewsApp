import Link from "next/link";
import { EventCard } from "@/components/EventCard";
import {
  listCategoriesWithCounts,
  listFeatured,
  listThisWeek,
} from "@/lib/queries";
import { formatSchedule, jstDateKey } from "@/lib/datetime";
import { site } from "@/lib/site";

// トップは更新頻度が高いので短め。ISR で配信する。
export const revalidate = 300;

export default async function HomePage() {
  const [thisWeek, featured, categories] = await Promise.all([
    listThisWeek(7),
    listFeatured(4),
    listCategoriesWithCounts(),
  ]);

  // 日付ごとにまとめると「今週何があるか」が一目で分かる
  const byDate = new Map<string, typeof thisWeek>();
  for (const event of thisWeek) {
    const key = jstDateKey(event.scheduledAt);
    byDate.set(key, [...(byDate.get(key) ?? []), event]);
  }

  return (
    <>
      <section className="mb-12">
        <h1 className="mb-3 text-3xl font-bold tracking-tight sm:text-4xl">
          これから、何が起きるのか。
        </h1>
        <p className="max-w-2xl leading-relaxed text-ink-600">
          官公庁・日本銀行・上場企業IRの発表から、
          <strong className="font-semibold text-ink-900">
            日程が決まっている未来の予定
          </strong>
          だけを集めました。結果は誰にも分かりません。だからこそ、予想する価値があります。
        </p>
      </section>

      {featured.length > 0 ? (
        <section className="mb-14">
          <h2 className="mb-4 text-xl font-bold tracking-tight">注目のイベント</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {featured.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="mb-14">
        <div className="mb-4 flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-bold tracking-tight">今週の予定</h2>
          <Link
            href="/events"
            className="text-sm font-medium text-accent-600 hover:text-accent-700"
          >
            すべて見る →
          </Link>
        </div>

        {byDate.size === 0 ? (
          <p className="rounded-xl border border-dashed border-ink-300 p-8 text-center text-sm text-ink-500">
            今週の予定はまだ登録されていません。
          </p>
        ) : (
          <div className="space-y-8">
            {[...byDate.entries()].map(([dateKey, events]) => (
              <div key={dateKey}>
                <h3 className="mb-3 border-b border-ink-200 pb-1.5 text-sm font-semibold text-ink-500">
                  {formatSchedule(events[0]!.scheduledAt, "DAY", {
                    withWeekday: true,
                  })}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  {events.map((event) => (
                    <EventCard key={event.id} event={event} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-4 text-xl font-bold tracking-tight">カテゴリから探す</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((category) => (
            <Link
              key={category.slug}
              href={`/categories/${category.slug}`}
              className="rounded-xl border border-ink-200 bg-white p-4 transition hover:border-ink-300 hover:shadow-sm"
            >
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="font-bold">{category.name}</span>
                <span className="text-xs text-ink-500">
                  {category.upcomingCount}件
                </span>
              </div>
              <p className="line-clamp-2 text-xs leading-relaxed text-ink-500">
                {category.description}
              </p>
            </Link>
          ))}
        </div>
      </section>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: site.name,
            url: site.url,
            description: site.description,
          }),
        }}
      />
    </>
  );
}
