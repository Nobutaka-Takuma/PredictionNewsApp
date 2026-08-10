import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { ClickTarget } from "@/lib/constants";
import { clientIpFrom, recordClick, visitorHash } from "@/lib/analytics";

export const dynamic = "force-dynamic";

/**
 * 外部リンクへの計測付きリダイレクト。
 *
 *   /api/track/click?e=<eventId>&t=MARKET | SOURCE
 *
 * サーバ側で数えてから 302 するので、JS 無効でもクリックを取りこぼさない。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const eventId = url.searchParams.get("e");
  const target = url.searchParams.get("t") ?? ClickTarget.MARKET;

  if (!eventId) {
    return NextResponse.json({ error: "missing event id" }, { status: 400 });
  }
  if (target !== ClickTarget.MARKET && target !== ClickTarget.SOURCE) {
    return NextResponse.json({ error: "invalid target" }, { status: 400 });
  }

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, marketUrl: true, primaryUrl: true, status: true },
  });

  if (!event) {
    return NextResponse.json({ error: "event not found" }, { status: 404 });
  }

  const destination =
    target === ClickTarget.MARKET ? event.marketUrl : event.primaryUrl;

  if (!destination) {
    // 予測市場がまだ紐付いていないイベント。詳細ページへ戻す。
    return NextResponse.redirect(new URL("/events", url.origin), 302);
  }

  // 外部への転送先は http(s) だけに限る（オープンリダイレクト対策）
  let parsed: URL;
  try {
    parsed = new URL(destination);
  } catch {
    return NextResponse.json({ error: "invalid destination" }, { status: 500 });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return NextResponse.json({ error: "invalid destination" }, { status: 500 });
  }

  try {
    await recordClick({
      eventId: event.id,
      target,
      referrer: request.headers.get("referer"),
      utmSource: url.searchParams.get("utm_source"),
      visitorHash: visitorHash(
        clientIpFrom(request.headers),
        request.headers.get("user-agent") ?? "",
      ),
    });
  } catch {
    // 計測に失敗しても送客そのものは止めない
  }

  const response = NextResponse.redirect(parsed.toString(), 302);
  response.headers.set("cache-control", "no-store");
  return response;
}
