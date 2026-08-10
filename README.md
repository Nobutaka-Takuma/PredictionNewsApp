# ミライカレンダー — 未来イベントデータベース（MVP）

AIが「これから起こる予定」を集め、SEOとXで人を集め、外部の予測市場へ送り出す**自動集客エンジン付きメディア**。

予測市場そのもの（オッズ、売買、アカウント、結果判定）は**作りません**。このMVPが検証するのは次の3点だけです。

| 仮説 | 何を見るか | どこで見るか |
| --- | --- | --- |
| **集客** | 未来イベントのページにトラフィックが来るか | `/admin/analytics` の累計PV・日別PV |
| **送客** | 「あなたの予想は？」で実際にリンクを踏むか | 同ページの **送客率（CTR）** |
| **コンテンツ** | どのジャンルが最も関心を集めるか | 同ページの **カテゴリ別CTR** |

---

## クイックスタート

```bash
npm install
cp .env.example .env      # ADMIN_PASSWORD と ADMIN_SESSION_SECRET は必ず変更する
npm run db:push           # SQLite にスキーマを作成
npm run db:seed           # カテゴリ・収集ソース・サンプルイベントを投入
npm run dev               # http://localhost:3000
```

管理画面は http://localhost:3000/admin （`.env` の `ADMIN_PASSWORD` でログイン）。

`ANTHROPIC_API_KEY` が無くてもサイト閲覧と管理画面は動きます。AI収集とX投稿文生成だけが使えません。

```bash
npm test          # ロジックのテスト（49件）
npm run typecheck # 型チェック
npm run build     # 本番ビルド
```

---

## 全体の流れ

```
         ① 収集                    ② 承認                  ③ 配信                ④ 計測
   ┌──────────────┐        ┌──────────────┐      ┌─────────────┐     ┌──────────────┐
   │ 官公庁 / 日銀 │        │  管理画面     │      │ イベント一覧 │     │ /api/track   │
   │ / 企業IR RSS │  ───▶  │  ・公開承認   │ ──▶ │ イベント詳細 │ ──▶│ クリック計測  │
   │      ↓       │        │  ・文言調整   │      │  （SEO）     │     │      ↓       │
   │  Claude で   │        │  ・市場URL    │      │      ↓       │     │  /admin/     │
   │  構造化抽出   │        │    紐付け     │      │  X 予約投稿  │     │  analytics   │
   └──────────────┘        └──────────────┘      └─────────────┘     └──────────────┘
        自動                    人手                    自動                 自動
```

**AIが集めたイベントは必ず `DRAFT`（承認待ち）で保存され、人が承認するまで公開されません。**
予測市場URLの紐付けも人手です（法務リスクを避けるため、市場の自動生成はしません）。

---

## ① データ収集（バックエンド）

### 実行方法

```bash
npm run ingest                  # 全ソースを巡回
npm run ingest -- --dry-run     # DBに書かず、何件取れるかだけ確認
npm run ingest -- --max=5       # 1ソース5件まで（LLMコストの試算用）
npm run ingest -- --source=<id> # 特定ソースだけ
```

本番では cron から叩きます。

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/ingest
```

### 抽出のしくみ

`src/lib/llm/extract.ts` が Claude の **structured outputs**（`output_config.format` + Zodスキーマ）で記事を構造化します。JSONパース失敗のリトライループは不要です。

抽出時の方針はプロンプトで固定しています。

- 原文にある事実だけを使い、日付・数値を推測で補わない
- **結果の予想は書かない**（扱うのは「いつ・何が起きるか」であって「どうなるか」ではない）
- 1記事に複数の予定があれば別イベントに分割する
- 日付が「2026年度上期」のように幅を持つ場合は `precision` を `MONTH` / `QUARTER` にする

`marketQuestion`（「日銀は3月会合で利上げを決めるか？」のような問いかけ文）もここで生成され、詳細ページのCTA見出しとX投稿の素材になります。

### コストを抑える3つの仕掛け

1. **`FetchedItem` 台帳** — 一度処理した記事URLは内容ハッシュが変わらない限りLLMを呼びません
2. **`INGEST_MAX_ITEMS_PER_SOURCE`** — 1回の実行で処理する記事数の上限
3. **`ANTHROPIC_EXTRACTION_EFFORT`（既定 `low`）** — 抽出は件数が多いので effort を下げています。投稿文生成だけ `medium`

システムプロンプトには `cache_control` を付けているため、2回目以降のリクエストはプロンプトキャッシュが効きます。

### 重複排除（2段構え）

| 段階 | 方法 | 拾えるもの |
| --- | --- | --- |
| 1 | `dedupeKey`（発表主体 + 正規化タイトル + 日付のハッシュ） | 【お知らせ】等の装飾違い、全角半角の揺れ |
| 2 | Dice係数によるタイトル類似度（同一主体・前後3日、しきい値0.82） | 「消費者物価指数(全国)の公表」と「消費者物価指数（全国）公表」 |

### 収集ソースの追加

`/admin/sources` から追加します。RSS/Atom はURLだけ、HTML一覧ページは `itemSelector`（1行を選ぶCSSセレクタ）が必要です。

初期投入されるソース（日銀・内閣府・総務省・金融庁・経産省・首相官邸・JPX）はいずれも実在の公開フィードですが、**サイト改修でURLが変わることがあります**。取得に失敗すると管理画面のソース一覧にエラーが表示されるので、そこで直してください。

---

## ② ユーザー向けメディア（フロントエンド）

| ルート | 内容 | 配信 |
| --- | --- | --- |
| `/` | 注目イベント・今週の予定・カテゴリ | ISR 5分 |
| `/events` | 全イベントを日付順（ページ送りあり） | ISR 5分 |
| `/events/[slug]` | **1イベント1ページ（SEOの要）** | ISR 10分 + 静的生成 |
| `/categories/[slug]` | カテゴリ別一覧 | ISR 5分 |
| `/sitemap.xml` `/robots.txt` `/feed.xml` | クローラ・アグリゲータ向け | ISR |

詳細ページには次を入れています。

- `schema.org/Event` の JSON-LD（検索結果のリッチ表示狙い）
- canonical / OGP / Twitter Card
- 一次情報への計測付きリンク
- **「あなたの予想は？」CTA** — `marketUrl` が設定されているイベントだけ表示。未設定なら「準備中」の枠が出ます

slugは日本語を残した形（例: `消費者物価指数-全国-生鮮食品を除く総合-公表-2026-08-15`）です。日本語slugはURL上ではパーセントエンコードされますが、検索エンジンはデコードして扱います。

---

## ③ 集客・分析

### X投稿

1. `/admin/events/[id]` で「X投稿案をAIで生成（3案）」を押す — 切り口の違う3案が `DRAFT` で保存されます
2. 文面を確認・編集して投稿日時を入れ、「予約する」
3. cron が予約時刻を過ぎたものを投稿します

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/publish-posts
```

エディタにはXの重み付き文字数（日本語2カウント、URL一律23）を表示し、280を超えると保存できません。

**X の認証情報（`X_API_KEY` 他4つ）が未設定の場合は dry-run** になります。実際には投稿されず「投稿済み」に進むので、本番前の動作確認に使えます。認証は OAuth 1.0a User Context（`src/lib/social/x-client.ts` で署名を自前実装）です。

### 送客トラッキング

外部リンクは必ず `/api/track/click?e=<eventId>&t=MARKET|SOURCE` を経由します。サーバ側で計測してから302リダイレクトするため、**JavaScriptが無効でもクリックを取りこぼしません**。GA4にも同じイベントを送っています（`NEXT_PUBLIC_GA_MEASUREMENT_ID` 設定時のみ）。

PVは詳細ページからのビーコン（`/api/track/view`）で計上します。ページ自体はISRで配信されるため、リクエストごとにサーバコードが走らないからです。

訪問者の識別子は IP+UA を**日次ソルト付きでハッシュ化**したもので、個人は特定できず翌日には別の値になります。

---

## 設定

`.env.example` に全項目の説明があります。最低限必要なのは3つです。

| 変数 | 必須 | 用途 |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | 開発は `file:./dev.db` |
| `ADMIN_PASSWORD` / `ADMIN_SESSION_SECRET` | ✅ | 管理画面ログイン（16文字以上の秘密鍵） |
| `ANTHROPIC_API_KEY` | AI機能に必要 | 収集・投稿文生成 |
| `CRON_SECRET` | cron に必要 | `/api/cron/*` の共有シークレット |
| `X_API_KEY` 他4つ | X投稿に必要 | 未設定なら dry-run |
| `NEXT_PUBLIC_SITE_URL` | 本番で必要 | sitemap / OGP / X投稿のリンク生成 |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | 任意 | GA4 |

管理画面の未設定項目はダッシュボード上部に警告として出ます。

---

## 技術構成

- **Next.js 16（App Router）+ React 19 + TypeScript** — 1イベント1ページをISRで静的配信しつつ、管理画面は動的レンダリング
- **Prisma 7 + SQLite** — 接続URLは `prisma.config.ts`、クライアントはドライバアダプタ経由
- **Tailwind CSS v4**
- **Anthropic SDK** — `claude-opus-5` / structured outputs / プロンプトキャッシュ / 拒否時のサーバサイドフォールバック

### Postgres への移行

MVPを抜けたら3箇所を変えるだけです。

1. `prisma/schema.prisma` の `provider` を `postgresql` に
2. `src/lib/db.ts` のアダプタを `@prisma/adapter-pg` に
3. `.env` の `DATABASE_URL` を差し替え

スキーマ側は enum を使わず文字列 + 定数（`src/lib/constants.ts`）で表現しているため、そのまま移行できます。

### ディレクトリ

```
prisma/            スキーマ・seed
scripts/ingest.ts  収集バッチのCLI
tests/             ロジックのテスト（node:test）
src/
  app/             公開ページ / 管理画面 / APIルート
  components/      EventCard, MarketCta, ViewTracker
  lib/
    ingest/        fetchers（RSS/HTML）, pipeline（収集本体）
    llm/           extract（構造化抽出）, social-copy（投稿文生成）
    social/        x-client（OAuth1.0a）, publish（予約投稿の実行）
    analytics.ts   クリック計測・ファネル集計
    datetime.ts    JST 固定の日時処理
    text.ts        正規化・重複排除・slug
```

---

## テスト

`npm test` で49件。厚めに検証しているのは、壊れても気づきにくい2箇所です。

- **JST/UTCの境界** — UTC 15:00以降はJSTの翌日。ここを取り違えると「9月19日の発表」が一覧で18日に並びます
- **重複排除** — 装飾括弧・全角半角・表現違いを同一イベントとみなせるか

収集パイプラインのネットワーク部分はローカルのフィクスチャサーバで検証しています（RSS/HTMLのパース、相対URLの絶対化、本文抽出時のnav/footer除去）。

---

## 運用上の注意

- **クローラの名乗り** — `CRAWLER_USER_AGENT` に連絡先を入れてください。相手先の `robots.txt` と利用規約は事前に確認を
- **掲載は事実のみ** — 結果の予想や見解を書かない方針をプロンプトで固定しています。フッターにも「賭博・投資の勧誘や助言ではない」旨を明記しています
- **予測市場リンク** — `rel="nofollow sponsored noopener"` を付与。利用可否は各サービスの規約と居住地域の法令の確認が必要です
- **管理画面の認証** — パスワード1本の最小構成です。社外にも開くならSSO/IdPに置き換えてください（`src/lib/auth.ts`）
