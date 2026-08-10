import { prisma } from "../db";
import { PostStatus } from "../constants";
import { truncate } from "../text";
import { postTweet } from "./x-client";

export interface PublishSummary {
  attempted: number;
  posted: number;
  failed: number;
  dryRun: number;
  errors: string[];
}

/**
 * 予約時刻を過ぎた SCHEDULED 投稿を X に流す。
 * cron から定期的に叩かれる想定（例: 5分おき）。
 */
export async function publishDuePosts(
  options: { limit?: number; now?: Date } = {},
): Promise<PublishSummary> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 10;

  const due = await prisma.socialPost.findMany({
    where: {
      status: PostStatus.SCHEDULED,
      scheduledAt: { lte: now },
    },
    orderBy: { scheduledAt: "asc" },
    take: limit,
  });

  const summary: PublishSummary = {
    attempted: due.length,
    posted: 0,
    failed: 0,
    dryRun: 0,
    errors: [],
  };

  for (const post of due) {
    try {
      const result = await postTweet(post.body);

      if (!result.ok) {
        summary.failed++;
        summary.errors.push(`${post.id}: ${result.error ?? "unknown error"}`);
        await prisma.socialPost.update({
          where: { id: post.id },
          data: {
            status: PostStatus.FAILED,
            error: truncate(result.error ?? "unknown error", 500),
          },
        });
        continue;
      }

      if (result.dryRun) summary.dryRun++;
      summary.posted++;

      await prisma.socialPost.update({
        where: { id: post.id },
        data: {
          status: PostStatus.POSTED,
          postedAt: new Date(),
          externalId: result.id,
          error: result.dryRun ? result.error ?? null : null,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      summary.failed++;
      summary.errors.push(`${post.id}: ${message}`);
      await prisma.socialPost.update({
        where: { id: post.id },
        data: { status: PostStatus.FAILED, error: truncate(message, 500) },
      });
    }
  }

  return summary;
}
