import Link from "next/link";
import { prisma } from "@/lib/db";
import { EventStatus } from "@/lib/constants";
import { formatSchedule } from "@/lib/datetime";
import { eventPath } from "@/lib/site";
import { requireAdmin } from "../guard";
import { setEventStatusAction } from "../actions";

export const dynamic = "force-dynamic";

const STATUS_TABS = [
  { value: "DRAFT", label: "承認待ち" },
  { value: "PUBLISHED", label: "公開中" },
  { value: "ARCHIVED", label: "アーカイブ" },
] as const;

export default async function AdminEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; unlinked?: string; q?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;

  const status = STATUS_TABS.some((t) => t.value === params.status)
    ? params.status!
    : EventStatus.DRAFT;
  const unlinked = params.unlinked === "1";
  const q = params.q?.trim();

  const events = await prisma.event.findMany({
    where: {
      status,
      ...(unlinked ? { marketUrl: null } : {}),
      ...(q ? { title: { contains: q } } : {}),
    },
    include: { category: true, _count: { select: { socialPosts: true } } },
    orderBy: [{ scheduledAt: "asc" }],
    take: 100,
  });

  const counts = await Promise.all(
    STATUS_TABS.map((tab) => prisma.event.count({ where: { status: tab.value } })),
  );

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">イベント</h1>
        <Link
          href="/admin/events/new"
          className="rounded-lg bg-ink-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-ink-800"
        >
          手動で追加
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {STATUS_TABS.map((tab, i) => (
          <Link
            key={tab.value}
            href={`/admin/events?status=${tab.value}`}
            className={`rounded-lg px-3 py-1.5 text-sm transition ${
              status === tab.value
                ? "bg-ink-900 font-semibold text-white"
                : "border border-ink-200 text-ink-600 hover:bg-ink-100"
            }`}
          >
            {tab.label}
            <span className="ml-1.5 text-xs opacity-70">{counts[i]}</span>
          </Link>
        ))}

        <form className="ml-auto flex gap-2" action="/admin/events">
          <input type="hidden" name="status" value={status} />
          <input
            name="q"
            defaultValue={q ?? ""}
            placeholder="タイトル検索"
            className="w-44 rounded-lg border border-ink-300 px-3 py-1.5 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg border border-ink-200 px-3 py-1.5 text-sm hover:bg-ink-100"
          >
            検索
          </button>
        </form>
      </div>

      {unlinked ? (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          予測市場URLが未設定のものだけを表示しています。
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-ink-200">
        <table className="w-full min-w-175 text-sm">
          <thead className="bg-ink-100 text-xs text-ink-600">
            <tr>
              <th className="p-2 text-left font-medium">予定日</th>
              <th className="p-2 text-left font-medium">タイトル</th>
              <th className="p-2 text-left font-medium">カテゴリ</th>
              <th className="p-2 text-center font-medium">重要度</th>
              <th className="p-2 text-center font-medium">市場URL</th>
              <th className="p-2 text-center font-medium">投稿</th>
              <th className="p-2 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-200">
            {events.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-ink-500">
                  該当するイベントがありません。
                </td>
              </tr>
            ) : (
              events.map((event) => (
                <tr key={event.id} className="align-top">
                  <td className="p-2 text-xs whitespace-nowrap text-ink-500">
                    {formatSchedule(event.scheduledAt, event.scheduledPrecision)}
                  </td>
                  <td className="p-2">
                    <Link
                      href={`/admin/events/${event.id}`}
                      className="font-medium hover:underline"
                    >
                      {event.title}
                    </Link>
                    <div className="text-xs text-ink-500">{event.publisher}</div>
                  </td>
                  <td className="p-2 text-xs">{event.category.name}</td>
                  <td className="p-2 text-center tabular-nums">
                    {event.importance}
                  </td>
                  <td className="p-2 text-center">
                    {event.marketUrl ? (
                      <span className="text-emerald-600">✓</span>
                    ) : (
                      <span className="text-ink-300">—</span>
                    )}
                  </td>
                  <td className="p-2 text-center text-xs tabular-nums">
                    {event._count.socialPosts}
                  </td>
                  <td className="p-2">
                    <div className="flex justify-end gap-1">
                      {status !== EventStatus.PUBLISHED ? (
                        <form action={setEventStatusAction}>
                          <input type="hidden" name="id" value={event.id} />
                          <input
                            type="hidden"
                            name="status"
                            value={EventStatus.PUBLISHED}
                          />
                          <button
                            type="submit"
                            className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                          >
                            公開
                          </button>
                        </form>
                      ) : (
                        <>
                          <Link
                            href={eventPath(event.slug)}
                            target="_blank"
                            className="rounded border border-ink-200 px-2 py-1 text-xs hover:bg-ink-100"
                          >
                            表示
                          </Link>
                          <form action={setEventStatusAction}>
                            <input type="hidden" name="id" value={event.id} />
                            <input
                              type="hidden"
                              name="status"
                              value={EventStatus.DRAFT}
                            />
                            <button
                              type="submit"
                              className="rounded border border-ink-200 px-2 py-1 text-xs hover:bg-ink-100"
                            >
                              非公開
                            </button>
                          </form>
                        </>
                      )}
                      {status !== EventStatus.ARCHIVED ? (
                        <form action={setEventStatusAction}>
                          <input type="hidden" name="id" value={event.id} />
                          <input
                            type="hidden"
                            name="status"
                            value={EventStatus.ARCHIVED}
                          />
                          <button
                            type="submit"
                            className="rounded border border-ink-200 px-2 py-1 text-xs text-ink-500 hover:bg-ink-100"
                          >
                            却下
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
