import { NextResponse } from "next/server";
import { checkCronSecret } from "@/lib/auth";
import { runIngest } from "@/lib/ingest/pipeline";
import { hasAnthropicKey } from "@/lib/llm/client";

export const dynamic = "force-dynamic";
// 収集は時間がかかるので上限を伸ばす（ホスティング側の上限にも従う）
export const maxDuration = 300;

/**
 * 収集バッチのエントリポイント。
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/ingest
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/ingest?kind=CALENDAR
 *
 * Vercel Cron / GitHub Actions などから叩く想定。
 * 予定表（CALENDAR）は日次、プレスリリース系はもう少し低頻度でよい。
 */
export async function GET(request: Request) {
  if (!checkCronSecret(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!hasAnthropicKey()) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY が未設定のため収集を実行できません" },
      { status: 503 },
    );
  }

  const url = new URL(request.url);
  const sourceId = url.searchParams.get("sourceId") ?? undefined;
  // ?kind=CALENDAR で予定表だけを回せる。国会日程のように日次で更新したい
  // ソースと、月次で十分なプレスリリース系とで頻度を分けるため。
  const kind = url.searchParams.get("kind") ?? undefined;
  const maxItems = url.searchParams.get("maxItems");

  try {
    const summary = await runIngest({
      sourceId,
      kind,
      maxItemsPerSource: maxItems ? Number(maxItems) : undefined,
    });
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
