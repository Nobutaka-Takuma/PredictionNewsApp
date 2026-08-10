import { NextResponse } from "next/server";
import { recordView } from "@/lib/analytics";

export const dynamic = "force-dynamic";

/**
 * 詳細ページの PV 計測ビーコン。
 * ページは ISR で配信されるため、表示側から1回だけ叩いて計上する。
 */
export async function POST(request: Request) {
  let eventId: string | undefined;
  try {
    const body = (await request.json()) as { eventId?: string };
    eventId = body.eventId;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  if (!eventId) return NextResponse.json({ ok: false }, { status: 400 });

  try {
    await recordView(eventId);
  } catch {
    // 存在しない ID などは黙って無視する（攻撃面を広げない）
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: true });
}
