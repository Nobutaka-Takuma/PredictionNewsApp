import { NextResponse } from "next/server";
import { checkCronSecret } from "@/lib/auth";
import { publishDuePosts } from "@/lib/social/publish";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * 予約投稿の実行。5〜15分おきに叩く想定。
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/publish-posts
 *
 * X の認証情報が未設定の場合は dry-run として POSTED に進める（本番前の動作確認用）。
 */
export async function GET(request: Request) {
  if (!checkCronSecret(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const summary = await publishDuePosts();
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
