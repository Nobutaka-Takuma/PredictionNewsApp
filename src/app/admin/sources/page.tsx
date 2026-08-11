import { prisma } from "@/lib/db";
import { formatSchedule } from "@/lib/datetime";
import {
  hasTemplatePlaceholders,
  resolveUrlTemplate,
} from "@/lib/ingest/url-template";
import { requireAdmin } from "../guard";
import { toggleSourceAction } from "../actions";
import { AddSourceForm } from "./AddSourceForm";

export const dynamic = "force-dynamic";

export default async function AdminSourcesPage() {
  await requireAdmin();

  const [sources, categories] = await Promise.all([
    prisma.source.findMany({
      orderBy: [{ enabled: "desc" }, { name: "asc" }],
      include: { _count: { select: { events: true } } },
    }),
    prisma.category.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  return (
    <>
      <h1 className="mb-2 text-2xl font-bold">収集ソース</h1>
      <p className="mb-6 text-sm text-ink-500">
        ここに登録したソースを <code className="text-xs">/api/cron/ingest</code>{" "}
        が巡回し、AIが未来イベントを抽出します。
      </p>

      <div className="mb-8 overflow-x-auto rounded-xl border border-ink-200">
        <table className="w-full min-w-150 text-sm">
          <thead className="bg-ink-100 text-xs text-ink-600">
            <tr>
              <th className="p-2 text-left font-medium">名称</th>
              <th className="p-2 text-left font-medium">種別</th>
              <th className="p-2 text-left font-medium">最終取得</th>
              <th className="p-2 text-right font-medium">イベント数</th>
              <th className="p-2 text-center font-medium">状態</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-200">
            {sources.map((source) => (
              <tr key={source.id} className="align-top">
                <td className="p-2">
                  <div className="font-medium">{source.name}</div>
                  {hasTemplatePlaceholders(source.url) ? (
                    // テンプレートのままではリンクを開けないので、
                    // 今日実行したら何を取りに行くかを展開して見せる
                    <>
                      <div className="max-w-100 truncate text-xs text-ink-400">
                        {source.url}
                      </div>
                      <a
                        href={resolveUrlTemplate(source.url, {
                          windowDays: source.windowDays,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block max-w-100 truncate text-xs text-ink-500 hover:underline"
                      >
                        → 本日の展開結果を開く
                      </a>
                    </>
                  ) : (
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block max-w-100 truncate text-xs text-ink-500 hover:underline"
                    >
                      {source.url}
                    </a>
                  )}
                  {source.lastError ? (
                    <div className="mt-1 text-xs text-rose-600">
                      {source.lastError}
                    </div>
                  ) : null}
                </td>
                <td className="p-2 text-xs">
                  {source.kind}
                  {source.kind === "CALENDAR" ? (
                    <div className="text-ink-400">{source.windowDays}日先まで</div>
                  ) : null}
                </td>
                <td className="p-2 text-xs whitespace-nowrap text-ink-500">
                  {source.lastFetchedAt
                    ? formatSchedule(source.lastFetchedAt, "EXACT")
                    : "未実行"}
                </td>
                <td className="p-2 text-right tabular-nums">
                  {source._count.events}
                </td>
                <td className="p-2 text-center">
                  <form action={toggleSourceAction}>
                    <input type="hidden" name="id" value={source.id} />
                    <button
                      type="submit"
                      className={`rounded px-2 py-1 text-xs font-medium ${
                        source.enabled
                          ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "bg-ink-100 text-ink-500 hover:bg-ink-200"
                      }`}
                    >
                      {source.enabled ? "有効" : "無効"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mb-3 text-lg font-bold">ソースを追加</h2>
      <AddSourceForm
        categorySlugs={categories.map((c) => ({ slug: c.slug, name: c.name }))}
      />
    </>
  );
}
