export const site = {
  name: "ミライカレンダー",
  tagline: "これから起こることの、事実だけ。",
  description:
    "官公庁・日本銀行・上場企業IRの発表から「これから起こる予定」だけを集めた未来イベントデータベース。政治、経済指標、企業決算の日程を先回りでチェックできます。",
  /** 本番の絶対URL。sitemap / OGP / X 投稿のリンク生成に使う。 */
  url:
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
    "http://localhost:3000",
  locale: "ja_JP",
  twitter: process.env.NEXT_PUBLIC_X_HANDLE ?? "",
} as const;

export function absoluteUrl(path: string): string {
  return `${site.url}${path.startsWith("/") ? path : `/${path}`}`;
}

export function eventPath(slug: string): string {
  return `/events/${encodeURIComponent(slug)}`;
}

export function eventUrl(slug: string): string {
  return absoluteUrl(eventPath(slug));
}

/** GA4 の測定ID。未設定ならタグを出力しない。 */
export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "";
