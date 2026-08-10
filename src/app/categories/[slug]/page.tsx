import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventCard } from "@/components/EventCard";
import {
  getCategoryBySlug,
  listCategoriesWithCounts,
  listUpcomingEvents,
} from "@/lib/queries";
import { formatSchedule, jstDateKey } from "@/lib/datetime";

export const revalidate = 300;

export async function generateStaticParams() {
  const categories = await listCategoriesWithCounts();
  return categories.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCategoryBySlug(slug);
  if (!category) return { title: "カテゴリが見つかりません" };

  return {
    title: `${category.name}のこれからの予定`,
    description:
      category.description ??
      `${category.name}に関する今後のイベント日程をまとめています。`,
    alternates: { canonical: `/categories/${category.slug}` },
  };
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const category = await getCategoryBySlug(slug);
  if (!category) notFound();

  const events = await listUpcomingEvents({ categorySlug: slug, take: 50 });

  const byDate = new Map<string, typeof events>();
  for (const event of events) {
    const key = jstDateKey(event.scheduledAt);
    byDate.set(key, [...(byDate.get(key) ?? []), event]);
  }

  return (
    <>
      <header className="mb-8">
        <h1 className="mb-2 text-3xl font-bold tracking-tight">
          {category.name}のこれからの予定
        </h1>
        {category.description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-ink-600">
            {category.description}
          </p>
        ) : null}
      </header>

      {events.length === 0 ? (
        <p className="rounded-xl border border-dashed border-ink-300 p-10 text-center text-sm text-ink-500">
          このカテゴリの今後のイベントはまだ登録されていません。
        </p>
      ) : (
        <div className="space-y-8">
          {[...byDate.entries()].map(([dateKey, dayEvents]) => (
            <section key={dateKey}>
              <h2 className="mb-3 border-b border-ink-200 pb-1.5 text-sm font-semibold text-ink-500">
                {formatSchedule(dayEvents[0]!.scheduledAt, "DAY", {
                  withWeekday: true,
                })}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {dayEvents.map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
