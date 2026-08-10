import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { toDatetimeLocalValue } from "@/lib/datetime";
import { eventPath } from "@/lib/site";
import { requireAdmin } from "../../guard";
import { EventForm } from "../EventForm";
import { GeneratePostsButton } from "../GeneratePostsButton";
import { PostEditor } from "../../posts/PostEditor";

export const dynamic = "force-dynamic";

export default async function AdminEventDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;

  const [event, categories] = await Promise.all([
    prisma.event.findUnique({
      where: { id },
      include: {
        source: { select: { name: true } },
        socialPosts: { orderBy: { createdAt: "desc" } },
      },
    }),
    prisma.category.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  if (!event) notFound();

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/events"
            className="text-xs text-ink-500 hover:underline"
          >
            ← イベント一覧
          </Link>
          <h1 className="mt-1 text-2xl font-bold">イベントを編集</h1>
        </div>
        <Link
          href={eventPath(event.slug)}
          target="_blank"
          className="rounded-lg border border-ink-200 px-3 py-1.5 text-sm hover:bg-ink-100"
        >
          公開ページを見る ↗
        </Link>
      </div>

      <dl className="mb-6 grid gap-x-6 gap-y-1 rounded-xl bg-ink-100 p-4 text-xs sm:grid-cols-3">
        <div className="flex gap-2">
          <dt className="text-ink-500">収集元</dt>
          <dd>{event.source?.name ?? "手動登録"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-500">抽出モデル</dt>
          <dd className="truncate">{event.extractionModel ?? "—"}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-500">確信度</dt>
          <dd>
            {event.extractionConfidence != null
              ? event.extractionConfidence.toFixed(2)
              : "—"}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-500">PV</dt>
          <dd className="tabular-nums">{event.viewCount}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-500">送客クリック</dt>
          <dd className="tabular-nums">{event.marketClickCount}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-500">slug</dt>
          <dd className="truncate">{event.slug}</dd>
        </div>
      </dl>

      <EventForm
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        event={{
          id: event.id,
          title: event.title,
          summary: event.summary,
          body: event.body ?? "",
          scheduledAtLocal: toDatetimeLocalValue(event.scheduledAt),
          scheduledPrecision: event.scheduledPrecision,
          isTentative: event.isTentative,
          publisher: event.publisher,
          primaryUrl: event.primaryUrl,
          marketUrl: event.marketUrl ?? "",
          marketLabel: event.marketLabel ?? "",
          marketQuestion: event.marketQuestion ?? "",
          categoryId: event.categoryId,
          importance: event.importance,
          tags: event.tags,
          status: event.status,
        }}
      />

      <section className="mt-12 border-t border-ink-200 pt-8">
        <h2 className="mb-1 text-lg font-bold">X（旧Twitter）投稿</h2>
        <p className="mb-4 text-sm text-ink-500">
          問いかけ型の投稿案をAIが作ります。生成しただけでは投稿されません。
          内容を確認して「予約する」を押すと、指定時刻に自動投稿されます。
        </p>

        <div className="mb-6">
          <GeneratePostsButton eventId={event.id} />
        </div>

        <div className="space-y-4">
          {event.socialPosts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-ink-300 p-6 text-center text-sm text-ink-500">
              まだ投稿案がありません。
            </p>
          ) : (
            event.socialPosts.map((post) => (
              <PostEditor
                key={post.id}
                post={{
                  id: post.id,
                  body: post.body,
                  status: post.status,
                  scheduledAtLocal: post.scheduledAt
                    ? toDatetimeLocalValue(post.scheduledAt)
                    : "",
                  eventTitle: event.title,
                  eventId: event.id,
                  error: post.error,
                  externalId: post.externalId,
                }}
              />
            ))
          )}
        </div>
      </section>
    </>
  );
}
