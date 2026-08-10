import Link from "next/link";
import { prisma } from "@/lib/db";
import {
  formatPercent,
  funnelByCategory,
  funnelByEvent,
} from "@/lib/analytics";
import { ClickTarget } from "@/lib/constants";
import { requireAdmin } from "../guard";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  await requireAdmin();

  const [byEvent, byCategory, totals, recentDays] = await Promise.all([
    funnelByEvent(30),
    funnelByCategory(),
    prisma.event.aggregate({
      _sum: { viewCount: true, marketClickCount: true },
      where: { status: "PUBLISHED" },
    }),
    prisma.dailyStat.groupBy({
      by: ["date"],
      _sum: { views: true, marketClicks: true },
      orderBy: { date: "desc" },
      take: 14,
    }),
  ]);

  const totalViews = totals._sum.viewCount ?? 0;
  const totalClicks = totals._sum.marketClickCount ?? 0;
  const overallCtr = totalViews > 0 ? totalClicks / totalViews : 0;

  const utmBreakdown = await prisma.clickEvent.groupBy({
    by: ["utmSource"],
    where: { target: ClickTarget.MARKET },
    _count: { _all: true },
    orderBy: { _count: { utmSource: "desc" } },
    take: 8,
  });

  return (
    <>
      <h1 className="mb-2 text-2xl font-bold">分析</h1>
      <p className="mb-6 text-sm text-ink-500">
        検証中の仮説: ①集客（PVは伸びるか）②送客（CTRは出るか）③コンテンツ（どのジャンルが刺さるか）
      </p>

      <section className="mb-8 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-ink-200 p-4">
          <div className="text-xs text-ink-500">累計PV</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {totalViews.toLocaleString("ja-JP")}
          </div>
        </div>
        <div className="rounded-xl border border-ink-200 p-4">
          <div className="text-xs text-ink-500">予測市場クリック</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">
            {totalClicks.toLocaleString("ja-JP")}
          </div>
        </div>
        <div className="rounded-xl border border-accent-500/40 bg-accent-500/5 p-4">
          <div className="text-xs text-accent-700">送客率（CTR）</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-accent-700">
            {formatPercent(overallCtr)}
          </div>
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-bold text-ink-700">
          日別（直近14日）
        </h2>
        <div className="overflow-x-auto rounded-xl border border-ink-200">
          <table className="w-full min-w-100 text-sm">
            <thead className="bg-ink-100 text-xs text-ink-600">
              <tr>
                <th className="p-2 text-left font-medium">日付</th>
                <th className="p-2 text-right font-medium">PV</th>
                <th className="p-2 text-right font-medium">送客</th>
                <th className="p-2 text-right font-medium">CTR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-200">
              {recentDays.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-4 text-center text-ink-500">
                    データがまだありません。
                  </td>
                </tr>
              ) : (
                recentDays.map((row) => {
                  const views = row._sum.views ?? 0;
                  const clicks = row._sum.marketClicks ?? 0;
                  return (
                    <tr key={row.date}>
                      <td className="p-2">{row.date}</td>
                      <td className="p-2 text-right tabular-nums">{views}</td>
                      <td className="p-2 text-right tabular-nums">{clicks}</td>
                      <td className="p-2 text-right tabular-nums">
                        {formatPercent(views > 0 ? clicks / views : 0)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-8 grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-3 text-sm font-bold text-ink-700">
            カテゴリ別（コンテンツ仮説）
          </h2>
          <div className="overflow-hidden rounded-xl border border-ink-200">
            <table className="w-full text-sm">
              <thead className="bg-ink-100 text-xs text-ink-600">
                <tr>
                  <th className="p-2 text-left font-medium">カテゴリ</th>
                  <th className="p-2 text-right font-medium">記事</th>
                  <th className="p-2 text-right font-medium">PV</th>
                  <th className="p-2 text-right font-medium">CTR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200">
                {byCategory.map((row) => (
                  <tr key={row.slug}>
                    <td className="p-2">{row.categoryName}</td>
                    <td className="p-2 text-right tabular-nums">{row.events}</td>
                    <td className="p-2 text-right tabular-nums">{row.views}</td>
                    <td className="p-2 text-right font-medium tabular-nums">
                      {formatPercent(row.ctr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-bold text-ink-700">
            流入元別の送客クリック
          </h2>
          <div className="overflow-hidden rounded-xl border border-ink-200">
            <table className="w-full text-sm">
              <thead className="bg-ink-100 text-xs text-ink-600">
                <tr>
                  <th className="p-2 text-left font-medium">utm_source</th>
                  <th className="p-2 text-right font-medium">クリック</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200">
                {utmBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="p-4 text-center text-ink-500">
                      データがまだありません。
                    </td>
                  </tr>
                ) : (
                  utmBreakdown.map((row) => (
                    <tr key={row.utmSource ?? "direct"}>
                      <td className="p-2">{row.utmSource ?? "（直接）"}</td>
                      <td className="p-2 text-right tabular-nums">
                        {row._count._all}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-bold text-ink-700">
          イベント別ファネル（PV上位30）
        </h2>
        <div className="overflow-x-auto rounded-xl border border-ink-200">
          <table className="w-full min-w-150 text-sm">
            <thead className="bg-ink-100 text-xs text-ink-600">
              <tr>
                <th className="p-2 text-left font-medium">イベント</th>
                <th className="p-2 text-left font-medium">カテゴリ</th>
                <th className="p-2 text-right font-medium">PV</th>
                <th className="p-2 text-right font-medium">送客</th>
                <th className="p-2 text-right font-medium">CTR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-200">
              {byEvent.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-4 text-center text-ink-500">
                    データがまだありません。
                  </td>
                </tr>
              ) : (
                byEvent.map((row) => (
                  <tr key={row.eventId}>
                    <td className="p-2">
                      <Link
                        href={`/admin/events/${row.eventId}`}
                        className="hover:underline"
                      >
                        {row.title}
                      </Link>
                      {!row.hasMarketUrl ? (
                        <span className="ml-2 text-xs text-amber-600">
                          市場URL未設定
                        </span>
                      ) : null}
                    </td>
                    <td className="p-2 text-xs">{row.categoryName}</td>
                    <td className="p-2 text-right tabular-nums">{row.views}</td>
                    <td className="p-2 text-right tabular-nums">
                      {row.marketClicks}
                    </td>
                    <td className="p-2 text-right font-medium tabular-nums">
                      {formatPercent(row.ctr)}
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
