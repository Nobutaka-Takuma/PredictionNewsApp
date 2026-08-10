import type { Metadata } from "next";
import Link from "next/link";
import { EventCard } from "@/components/EventCard";
import { countUpcomingEvents, listUpcomingEvents } from "@/lib/queries";
import { formatSchedule, jstDateKey } from "@/lib/datetime";

export const revalidate = 300;

const PAGE_SIZE = 30;

export const metadata: Metadata = {
  title: "これからのイベント一覧",
  description:
    "政治、経済指標、企業決算など、日程が公表されている今後のイベントを時系列でまとめています。",
  alternates: { canonical: "/events" },
};

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1") || 1);

  const [events, total] = await Promise.all([
    listUpcomingEvents({ take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }),
    countUpcomingEvents(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const byDate = new Map<string, typeof events>();
  for (const event of events) {
    const key = jstDateKey(event.scheduledAt);
    byDate.set(key, [...(byDate.get(key) ?? []), event]);
  }

  return (
    <>
      <header className="mb-8">
        <h1 className="mb-2 text-3xl font-bold tracking-tight">
          これからのイベント
        </h1>
        <p className="text-sm text-ink-600">
          公表済みの予定を日付順に並べています（全{total}件）。
        </p>
      </header>

      {events.length === 0 ? (
        <p className="rounded-xl border border-dashed border-ink-300 p-10 text-center text-sm text-ink-500">
          該当するイベントがありません。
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

      {totalPages > 1 ? (
        <nav
          aria-label="ページ送り"
          className="mt-10 flex items-center justify-between border-t border-ink-200 pt-6 text-sm"
        >
          {page > 1 ? (
            <Link
              href={`/events?page=${page - 1}`}
              className="rounded-lg border border-ink-200 px-4 py-2 hover:bg-ink-100"
            >
              ← 前のページ
            </Link>
          ) : (
            <span />
          )}
          <span className="text-ink-500">
            {page} / {totalPages}
          </span>
          {page < totalPages ? (
            <Link
              href={`/events?page=${page + 1}`}
              className="rounded-lg border border-ink-200 px-4 py-2 hover:bg-ink-100"
            >
              次のページ →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
