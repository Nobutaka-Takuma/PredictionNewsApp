"use client";

/**
 * 予測市場への送客ボタン。MVP の主要指標そのもの。
 *
 * リンク先は自前の /api/track/click で、そこで計測してから外部へ 302 する。
 * JS が無効でも計測が落ちないようにサーバ側で数え、GA4 には補助的にイベントを送る。
 */
export function MarketCta({
  eventId,
  question,
  marketLabel,
  className = "",
}: {
  eventId: string;
  question: string;
  marketLabel: string | null;
  className?: string;
}) {
  return (
    <a
      href={`/api/track/click?e=${encodeURIComponent(eventId)}&t=MARKET`}
      target="_blank"
      rel="nofollow sponsored noopener noreferrer"
      onClick={() => {
        // GA4 側でも同じイベントを取っておくと、流入元別の分析がしやすい
        window.gtag?.("event", "market_cta_click", {
          event_id: eventId,
          market_label: marketLabel ?? "unknown",
        });
      }}
      className={`group flex flex-col gap-1 rounded-xl bg-accent-600 px-5 py-4 text-white shadow-sm transition hover:bg-accent-700 ${className}`}
    >
      <span className="text-sm font-semibold opacity-90">
        あなたの予想は？
      </span>
      <span className="text-base leading-snug font-bold">{question}</span>
      <span className="mt-1 inline-flex items-center gap-1 text-sm opacity-90">
        {marketLabel ? `${marketLabel}で予想を見る` : "予測市場で予想を見る"}
        <span aria-hidden className="transition group-hover:translate-x-0.5">
          →
        </span>
      </span>
    </a>
  );
}

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}
