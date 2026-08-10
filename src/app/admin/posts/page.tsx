import Link from "next/link";
import { prisma } from "@/lib/db";
import { PostStatus } from "@/lib/constants";
import { toDatetimeLocalValue } from "@/lib/datetime";
import { getXCredentials } from "@/lib/social/x-client";
import { requireAdmin } from "../guard";
import { PostEditor } from "./PostEditor";

export const dynamic = "force-dynamic";

const TABS = [
  { value: "DRAFT", label: "下書き" },
  { value: "SCHEDULED", label: "予約済み" },
  { value: "POSTED", label: "投稿済み" },
  { value: "FAILED", label: "失敗" },
] as const;

export default async function AdminPostsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const status = TABS.some((t) => t.value === params.status)
    ? params.status!
    : PostStatus.DRAFT;

  const [posts, counts] = await Promise.all([
    prisma.socialPost.findMany({
      where: { status },
      include: { event: { select: { title: true, id: true } } },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
      take: 50,
    }),
    Promise.all(
      TABS.map((t) => prisma.socialPost.count({ where: { status: t.value } })),
    ),
  ]);

  const hasXCreds = Boolean(getXCredentials());

  return (
    <>
      <h1 className="mb-2 text-2xl font-bold">X投稿</h1>
      <p className="mb-4 text-sm text-ink-500">
        予約した投稿は <code className="text-xs">/api/cron/publish-posts</code>{" "}
        を定期実行することで送信されます。
      </p>

      {!hasXCreds ? (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          X の認証情報が未設定です。予約しても実際には投稿されず、dry-run
          として「投稿済み」に進みます（本番前の動作確認用）。
        </div>
      ) : null}

      <div className="mb-6 flex flex-wrap gap-2">
        {TABS.map((tab, i) => (
          <Link
            key={tab.value}
            href={`/admin/posts?status=${tab.value}`}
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
      </div>

      <div className="space-y-4">
        {posts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-ink-300 p-10 text-center text-sm text-ink-500">
            該当する投稿はありません。イベント詳細から投稿案を生成してください。
          </p>
        ) : (
          posts.map((post) => (
            <PostEditor
              key={post.id}
              post={{
                id: post.id,
                body: post.body,
                status: post.status,
                scheduledAtLocal: post.scheduledAt
                  ? toDatetimeLocalValue(post.scheduledAt)
                  : "",
                eventTitle: post.event.title,
                eventId: post.event.id,
                error: post.error,
                externalId: post.externalId,
              }}
            />
          ))
        )}
      </div>
    </>
  );
}
