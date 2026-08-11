/**
 * SQLite は enum を持たないため、状態値はここで一元管理する。
 * DB に入る文字列はすべてこのファイルの定数を経由させること。
 */

export const EventStatus = {
  /** AI が収集した直後。管理画面での承認待ち。公開ページには出ない。 */
  DRAFT: "DRAFT",
  /** 公開中。SEO 対象。 */
  PUBLISHED: "PUBLISHED",
  /** 開催済み・却下。一覧からは外れるが URL は生き続ける。 */
  ARCHIVED: "ARCHIVED",
} as const;
export type EventStatus = (typeof EventStatus)[keyof typeof EventStatus];

export const SourceKind = {
  /** RSS / Atom フィード。1アイテム = 1記事。 */
  RSS: "RSS",
  /** HTML の記事一覧ページ。行にリンクがあるものだけを拾う。 */
  HTML: "HTML",
  /**
   * 予定表ページ。1ページに数十件の予定が表形式で並ぶもの
   * （e-Stat 公表予定、日銀 公表予定、国会日程など）。
   *
   * RSS/HTML と決定的に違うのは LLM の呼び出し単位。
   * 行ごとに呼ぶと1ページで数十回になるので、ページ全体を1回で渡す。
   */
  CALENDAR: "CALENDAR",
  /** 人手登録専用。収集バッチは巡回しない。 */
  MANUAL: "MANUAL",
} as const;
export type SourceKind = (typeof SourceKind)[keyof typeof SourceKind];

/** 予定日時をどこまで特定できているか */
export const SchedulePrecision = {
  /** 2026-04-30 15:00 まで判明 */
  EXACT: "EXACT",
  /** 日付まで判明 */
  DAY: "DAY",
  /** 「2026年5月中」 */
  MONTH: "MONTH",
  /** 「2026年度第2四半期」 */
  QUARTER: "QUARTER",
} as const;
export type SchedulePrecision =
  (typeof SchedulePrecision)[keyof typeof SchedulePrecision];

export const PostStatus = {
  DRAFT: "DRAFT",
  SCHEDULED: "SCHEDULED",
  POSTED: "POSTED",
  FAILED: "FAILED",
  CANCELED: "CANCELED",
} as const;
export type PostStatus = (typeof PostStatus)[keyof typeof PostStatus];

export const ClickTarget = {
  /** 予測市場への送客 — 検証したい主指標 */
  MARKET: "MARKET",
  /** 一次情報へのリンク */
  SOURCE: "SOURCE",
} as const;
export type ClickTarget = (typeof ClickTarget)[keyof typeof ClickTarget];

export const IngestStatus = {
  RUNNING: "RUNNING",
  SUCCESS: "SUCCESS",
  FAILED: "FAILED",
} as const;

/** 初期カテゴリ。コンテンツ仮説（どのジャンルが刺さるか）の検証単位でもある。 */
export const DEFAULT_CATEGORIES = [
  {
    slug: "politics",
    name: "政治・選挙",
    description:
      "国政選挙、内閣改造、国会の会期、法案の採決など、政治日程に関する未来のイベント。",
    sortOrder: 10,
    colorToken: "rose",
  },
  {
    slug: "economy",
    name: "経済指標",
    description:
      "日銀金融政策決定会合、GDP速報、消費者物価指数など、マーケットが注視する経済統計の発表予定。",
    sortOrder: 20,
    colorToken: "amber",
  },
  {
    slug: "earnings",
    name: "企業決算・IR",
    description:
      "上場企業の決算発表、株主総会、新製品発表会など、企業から公表されている今後の予定。",
    sortOrder: 30,
    colorToken: "emerald",
  },
  {
    slug: "policy",
    name: "制度・規制",
    description:
      "法改正の施行日、行政の制度変更、パブリックコメントの締切など、ルールが変わる日。",
    sortOrder: 40,
    colorToken: "sky",
  },
  {
    slug: "tech",
    name: "テクノロジー",
    description:
      "新技術の公開予定、大型カンファレンス、サービス提供開始日など。",
    sortOrder: 50,
    colorToken: "violet",
  },
  {
    slug: "sports-culture",
    name: "スポーツ・文化",
    description: "大会日程、開催地決定、賞の発表など。",
    sortOrder: 60,
    colorToken: "slate",
  },
] as const;
