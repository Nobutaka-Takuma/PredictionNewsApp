"use client";

import { useEffect, useRef } from "react";

/**
 * 詳細ページの PV 計測。
 * ページ自体は ISR で配信するためリクエストごとにサーバコードが走らない。
 * そこで表示側から1回だけビーコンを送って計上する。
 */
export function ViewTracker({ eventId }: { eventId: string }) {
  const sent = useRef(false);

  useEffect(() => {
    // React の StrictMode で二重発火しないようガードする
    if (sent.current) return;
    sent.current = true;

    const body = JSON.stringify({ eventId });
    const blob = new Blob([body], { type: "application/json" });

    // 離脱時でも落ちにくい sendBeacon を優先する
    if (navigator.sendBeacon?.("/api/track/view", blob)) return;

    void fetch("/api/track/view", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {
      /* 計測失敗は本文表示に影響させない */
    });
  }, [eventId]);

  return null;
}
