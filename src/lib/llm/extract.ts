import * as z from "zod/v4";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  EXTRACTION_EFFORT,
  FALLBACK_BETA,
  MODEL,
  getAnthropic,
  isRefusal,
} from "./client";
import { DEFAULT_CATEGORIES, SchedulePrecision } from "../constants";
import { truncate } from "../text";

const CATEGORY_SLUGS = DEFAULT_CATEGORIES.map((c) => c.slug);

/**
 * LLM に返させるスキーマ。
 * 「未来の予定・決定事項」だけを構造化して取り出すのがこの層の責務で、
 * 予測市場そのもの（オッズ・設問）は MVP スコープ外なので生成しない。
 */
const ExtractedEventSchema = z.object({
  title: z
    .string()
    .describe(
      "イベント名。日本語、60字以内。「いつ・誰が・何をするか」が一目で分かる体言止め。憶測を足さず、原文にある事実だけで構成する。",
    ),
  summary: z
    .string()
    .describe(
      "一覧と meta description に使う要約。日本語120〜160字。何が起きる予定で、なぜ注目されるのかを1〜2文で。",
    ),
  body: z
    .string()
    .describe(
      "詳細ページ本文。日本語300〜600字。背景、当日何が発表されるのか、注目点を平易に説明する。原文に無い数値や結果の予想は書かない。予定表の1行など元情報が乏しく、書くと憶測になる場合は空文字にする。",
    ),
  scheduledDate: z
    .string()
    .describe(
      "予定日。YYYY-MM-DD 形式（日本時間）。月までしか分からない場合は当月1日、四半期の場合は当該四半期の初月1日を入れる。",
    ),
  scheduledTime: z
    .string()
    .nullable()
    .describe(
      "予定時刻。HH:mm 形式（24時間制・日本時間）。時刻が明記されていなければ null。",
    ),
  precision: z
    .enum([
      SchedulePrecision.EXACT,
      SchedulePrecision.DAY,
      SchedulePrecision.MONTH,
      SchedulePrecision.QUARTER,
    ])
    .describe(
      "日時をどこまで特定できたか。EXACT=時刻まで判明、DAY=日まで、MONTH=月まで、QUARTER=四半期まで。",
    ),
  isTentative: z
    .boolean()
    .describe(
      "「予定」「見込み」「調整中」など、日程が変わりうる書かれ方をしていれば true。",
    ),
  publisher: z
    .string()
    .describe("発表主体の正式名称（例: 日本銀行、総務省、トヨタ自動車）。"),
  categorySlug: z
    .enum(CATEGORY_SLUGS as [string, ...string[]])
    .describe("最も近いカテゴリ。"),
  importance: z
    .number()
    .int()
    .describe(
      "一般読者から見た注目度。1=ごく限られた関係者向け、3=業界内で話題、5=全国ニュースになる規模。",
    ),
  tags: z
    .array(z.string())
    .describe("検索・関連表示に使うタグ。日本語の名詞で最大5個。"),
  marketQuestion: z
    .string()
    .describe(
      "このイベントの結果を予想する問いかけ文。「〜は〜するか？」の形で、YES/NO または選択肢で答えられる一文にする。結果そのものは書かない。",
    ),
  confidence: z
    .number()
    .describe(
      "この抽出が正確である確信度 0.0〜1.0。日付が曖昧、出典が間接的、といった場合は下げる。",
    ),
});

const ExtractionResultSchema = z.object({
  /** 未来のイベントを含むか。過去記事・一般ニュースはここで弾く。 */
  containsFutureEvent: z.boolean().describe(
    "この記事が『これから起こる予定・決定事項』を含むなら true。過去の出来事の報告のみ、意見記事、商品広告などは false。",
  ),
  reason: z
    .string()
    .describe("true / false と判断した理由を日本語1文で。"),
  events: z
    .array(ExtractedEventSchema)
    .describe(
      "抽出した未来イベント。1つの記事に複数の予定が含まれる場合は分割する。containsFutureEvent が false なら空配列。",
    ),
});

export type ExtractedEvent = z.infer<typeof ExtractedEventSchema>;
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

const SYSTEM_PROMPT = `あなたは日本の「未来イベントデータベース」を編集する記者兼データ整備担当です。

役割は、官公庁・日本銀行・上場企業IRなどの発表文から「これから起こることが確定または予定されている出来事」だけを取り出し、構造化することです。

守ること:
- 原文に書かれている事実だけを使う。日付・数値・主体名を推測で補わない。
- 結果の予想や見解は書かない。このデータベースが扱うのは「いつ・何が起きるか」であって「どうなるか」ではない。
- すでに終わった出来事、日付のない一般論、意見記事は containsFutureEvent = false とする。
- 1つの記事に複数の予定（例: 決算発表日と株主総会日）があれば、別々のイベントに分ける。
- 日付が「2026年度上期」のように幅を持つ場合は precision を MONTH か QUARTER にし、幅の先頭日を scheduledDate に入れる。
- 読者は経済ニュースに詳しくない一般層。専門用語には短い言い換えを添える。

marketQuestion は、読者に「あなたの予想は？」と問いかけるための一文です。
結論を書かず、答えが分かれる論点を突いてください（例:「日銀は3月会合で利上げを決めるか？」）。`;

function buildArticlePrompt(input: ExtractionInput): string {
  const parts = [
    `【発表主体（ソース登録上）】${input.sourcePublisher}`,
    `【取得元URL】${input.url}`,
    input.publishedAt
      ? `【記事の掲載日】${input.publishedAt.toISOString().slice(0, 10)}`
      : null,
    `【本日の日付（日本時間）】${input.today}`,
    "",
    `【タイトル】\n${input.title}`,
    "",
    `【本文】\n${truncate(input.content, 12000)}`,
  ].filter(Boolean);

  return `${parts.join("\n")}

上記の発表から、未来のイベントを抽出してください。
「本日の日付」より後に起こる予定だけが対象です。それより前の日付しか含まれない場合は containsFutureEvent = false にしてください。`;
}

/**
 * 予定表ページ用のプロンプト。
 *
 * 記事と違い、1ページに数十件の予定が表形式で並んでいる。
 * 「1行 = 1イベント」であることと、行に無い背景を書かないことを明示する。
 */
function buildCalendarPrompt(input: ExtractionInput): string {
  const window = input.window
    ? `【対象期間】${input.window.start} 〜 ${input.window.end}`
    : null;

  const parts = [
    `【発表主体（ソース登録上）】${input.sourcePublisher}`,
    `【取得元URL】${input.url}`,
    `【本日の日付（日本時間）】${input.today}`,
    window,
    "",
    `【ページ名】\n${input.title}`,
    "",
    `【予定表の内容】\n${truncate(input.content, 24000)}`,
  ].filter(Boolean);

  return `${parts.join("\n")}

これは予定表ページです。表の各行がひとつの予定にあたります。

- 「本日の日付」より後の予定だけを抽出してください。過去の行は無視します。
- 表の1行から読み取れる以上のことを書かないでください。背景説明が書けない場合、body は空文字で構いません。憶測で埋めないこと。
- 発表時刻の列（8:50、14:00 など）があれば precision を EXACT にし、scheduledTime に入れてください。
- 同じ統計の「1次速報」「2次速報」のように別日程で複数回あるものは、それぞれ別のイベントにしてください。
- 抽出するのは最大${input.maxEvents ?? 30}件までとし、それを超える場合は一般読者の関心が高いもの（全国紙が報じる規模のもの）を優先してください。
- 予定が1件も無い場合は containsFutureEvent = false にしてください。`;
}

export interface ExtractionInput {
  title: string;
  content: string;
  url: string;
  sourcePublisher: string;
  publishedAt?: Date | null;
  /** YYYY-MM-DD (JST) — 「未来かどうか」の判定基準日 */
  today: string;
  /** "article"（記事から拾う）か "calendar"（予定表から拾う）か */
  inputKind?: "article" | "calendar";
  /** 予定表の対象期間（プロンプトに明示して範囲外を弾く） */
  window?: { start: string; end: string };
  /** 予定表から取り出す上限件数 */
  maxEvents?: number;
}

export interface ExtractionOutcome {
  result: ExtractionResult | null;
  /** 監査用の生 JSON */
  raw: string | null;
  model: string;
  /** 安全性分類器に拒否された場合 true（その記事はスキップする） */
  refused: boolean;
  inputTokens: number;
  outputTokens: number;
}

/**
 * 記事1件から未来イベントを構造化抽出する。
 *
 * structured outputs（output_config.format）を使うのでレスポンスは必ず
 * スキーマに沿った JSON になる。パース失敗のリトライループは不要。
 */
export async function extractEvents(
  input: ExtractionInput,
): Promise<ExtractionOutcome> {
  const client = getAnthropic();
  const isCalendar = input.inputKind === "calendar";

  // ストリーミングで受ける。
  // 予定表は1回で数十件返すため max_tokens を大きく取る必要があり、
  // SDK は非ストリーミングで max_tokens が約21000を超えるとエラーにする
  // （10分のリクエストタイムアウトを超えうるため）。
  // 記事側も含めて経路を1本に揃えておく。
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: isCalendar ? 32000 : 16000,
    betas: [FALLBACK_BETA],
    // 拒否された場合は Anthropic 側が適切な代替モデルへ自動で回す
    fallbacks: "default",
    output_config: {
      effort: EXTRACTION_EFFORT,
      format: betaZodOutputFormat(ExtractionResultSchema),
    },
    system: [
      {
        type: "text",
        text: SYSTEM_PROMPT,
        // システムプロンプトは全リクエスト共通なのでキャッシュする
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: isCalendar
          ? buildCalendarPrompt(input)
          : buildArticlePrompt(input),
      },
    ],
  });

  const message = await stream.finalMessage();

  const usage = {
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
  };

  // content を読む前に必ず stop_reason を確認する
  if (isRefusal(message)) {
    return {
      result: null,
      raw: null,
      model: message.model ?? MODEL,
      refused: true,
      ...usage,
    };
  }

  const parsed = message.parsed_output;
  if (!parsed) {
    return {
      result: null,
      raw: null,
      model: message.model ?? MODEL,
      refused: false,
      ...usage,
    };
  }

  return {
    result: parsed,
    raw: JSON.stringify(parsed),
    model: message.model ?? MODEL,
    refused: false,
    ...usage,
  };
}

/** LLM 出力の値域をアプリ側で最終チェックする（スキーマでは範囲制約が効かないため） */
export function sanitizeExtractedEvent(e: ExtractedEvent): ExtractedEvent {
  return {
    ...e,
    importance: Math.min(5, Math.max(1, Math.round(e.importance))),
    confidence: Math.min(1, Math.max(0, e.confidence)),
    tags: e.tags.slice(0, 5).map((t) => t.trim()).filter(Boolean),
    categorySlug: (CATEGORY_SLUGS as readonly string[]).includes(e.categorySlug)
      ? e.categorySlug
      : "policy",
  };
}
