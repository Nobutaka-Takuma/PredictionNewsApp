import Link from "next/link";
import { prisma } from "@/lib/db";
import { EventStatus, PostStatus } from "@/lib/constants";
import { formatSchedule } from "@/lib/datetime";
import { funnelByCategory, formatPercent } from "@/lib/analytics";
import { hasAnthropicKey } from "@/lib/llm/client";
import { getXCredentials } from "@/lib/social/x-client";
import { requireAdmin } from "./guard";

export const dynamic = "force-dynamic";

function Stat({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: number | string;
  hint?: string;
  href?: string;
}) {
  const inner = (
    <div className="rounded-xl border border-ink-200 p-4 transition hover:border-ink-300">
      <div className="text-xs font-medium text-ink-500">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {hint ? <div className="mt-0.5 text-xs text-ink-400">{hint}</div> : null}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export default async function AdminDashboard() {
  await requireAdmin();

  const [drafts, published, scheduledPosts, draftPosts, unlinked, recentRuns, byCategory] =
    await Promise.all([
      prisma.event.count({ where: { status: EventStatus.DRAFT } }),
      prisma.event.count({ where: { status: EventStatus.PUBLISHED } }),
      prisma.socialPost.count({ where: { status: PostStatus.SCHEDULED } }),
      prisma.socialPost.count({ where: { status: PostStatus.DRAFT } }),
      prisma.event.count({
        where: { status: EventStatus.PUBLISHED, marketUrl: null },
      }),
      prisma.ingestRun.findMany({
        orderBy: { startedAt: "desc" },
        take: 5,
        include: { source: { select: { name: true } } },
      }),
      funnelByCategory(),
    ]);

  const nextEvents = await prisma.event.findMany({
    where: { status: EventStatus.PUBLISHED, scheduledAt: { gte: new Date() } },
    orderBy: { scheduledAt: "asc" },
    take: 5,
    select: {
      id: true,
      title: true,
      scheduledAt: true,
      scheduledPrecision: true,
      marketUrl: true,
    },
  });

  const missingKeys = [
    hasAnthropicKey() ? null : "ANTHROPIC_API_KEY（収集・投稿生成が動きません）",
    getXCredentials() ? null : "X_API_KEY 他（X投稿は dry-run になります）",
    process.env.CRON_SECRET ? null : "CRON_SECRET（cron エンドポイントが 401 になります）",
  ].filter(Boolean) as string[];

  return (
    <>
      <h1 className="mb-6 text-2xl font-bold">ダッシュボード</h1>

      {missingKeys.length > 0 ? (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="mb-1 font-semibold text-amber-900">
            未設定の環境変数があります
          </p>
          <ul className="list-inside list-disc text-amber-800">
            {missingKeys.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <section className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="承認待ちイベント"
          value={drafts}
          hint="AIが収集したDRAFT"
          href="/admin/events?status=DRAFT"
        />
        <Stat
          label="公開中"
          value={published}
          href="/admin/events?status=PUBLISHED"
        />
        <Stat
          label="市場URL未紐付け"
          value={unlinked}
          hint="公開中で送客先が空"
          href="/admin/events?status=PUBLISHED&unlinked=1"
        />
        <Stat
          label="X投稿"
          value={`${scheduledPosts} / ${draftPosts}`}
          hint="予約済 / 下書き"
          href="/admin/posts"
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-sm font-bold text-ink-700">直近の公開予定</h2>
          <ul className="divide-y divide-ink-200 rounded-xl border border-ink-200">
            {nextEvents.length === 0 ? (
              <li className="p-4 text-sm text-ink-500">
                公開中の今後のイベントはありません。
              </li>
            ) : (
              nextEvents.map((e) => (
                <li key={e.id} className="p-3 text-sm">
                  <Link
                    href={`/admin/events/${e.id}`}
                    className="font-medium hover:underline"
                  >
                    {e.title}
                  </Link>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-500">
                    <span>
                      {formatSchedule(e.scheduledAt, e.scheduledPrecision)}
                    </span>
                    {e.marketUrl ? (
                      <span className="text-emerald-600">市場URLあり</span>
                    ) : (
                      <span className="text-amber-600">市場URL未設定</span>
                    )}
                  </div>
                </li>
              ))
            )}
          </ul>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-bold text-ink-700">
            カテゴリ別の送客率
          </h2>
          <div className="overflow-hidden rounded-xl border border-ink-200">
            <table className="w-full text-sm">
              <thead className="bg-ink-100 text-xs text-ink-600">
                <tr>
                  <th className="p-2 text-left font-medium">カテゴリ</th>
                  <th className="p-2 text-right font-medium">PV</th>
                  <th className="p-2 text-right font-medium">送客</th>
                  <th className="p-2 text-right font-medium">CTR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200">
                {byCategory.map((row) => (
                  <tr key={row.slug}>
                    <td className="p-2">{row.categoryName}</td>
                    <td className="p-2 text-right tabular-nums">{row.views}</td>
                    <td className="p-2 text-right tabular-nums">
                      {row.marketClicks}
                    </td>
                    <td className="p-2 text-right tabular-nums font-medium">
                      {formatPercent(row.ctr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-sm font-bold text-ink-700">直近の収集実行</h2>
        <div className="overflow-x-auto rounded-xl border border-ink-200">
          <table className="w-full min-w-125 text-sm">
            <thead className="bg-ink-100 text-xs text-ink-600">
              <tr>
                <th className="p-2 text-left font-medium">開始</th>
                <th className="p-2 text-left font-medium">ソース</th>
                <th className="p-2 text-left font-medium">状態</th>
                <th className="p-2 text-right font-medium">取得</th>
                <th className="p-2 text-right font-medium">新規</th>
                <th className="p-2 text-right font-medium">重複</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-200">
              {recentRuns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-4 text-center text-ink-500">
                    まだ実行履歴がありません。
                  </td>
                </tr>
              ) : (
                recentRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="p-2 text-xs whitespace-nowrap text-ink-500">
                      {formatSchedule(run.startedAt, "EXACT")}
                    </td>
                    <td className="p-2">{run.source?.name ?? "—"}</td>
                    <td className="p-2">
                      <span
                        className={
                          run.status === "SUCCESS"
                            ? "text-emerald-600"
                            : run.status === "FAILED"
                              ? "text-rose-600"
                              : "text-ink-500"
                        }
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="p-2 text-right tabular-nums">
                      {run.itemsFetched}
                    </td>
                    <td className="p-2 text-right tabular-nums">
                      {run.eventsCreated}
                    </td>
                    <td className="p-2 text-right tabular-nums">
                      {run.duplicates}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
