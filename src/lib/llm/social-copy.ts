import * as z from "zod/v4";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  COPYWRITING_EFFORT,
  FALLBACK_BETA,
  MODEL,
  getAnthropic,
  isRefusal,
} from "./client";

/**
 * X（旧Twitter）投稿文の自動生成。
 * SNS は「予測市場への広告」なので、ニュース報告ではなく問いかけで終わらせる。
 */

const PostVariantSchema = z.object({
  body: z
    .string()
    .describe(
      "投稿本文。日本語。URLとハッシュタグを除いて200字以内。1行目で事実（いつ・何が）、最後に読者への問いかけで締める。絵文字は使っても1個まで。",
    ),
  hashtags: z
    .array(z.string())
    .describe("ハッシュタグ。#を含まない語で最大2個。日本語可。"),
  angle: z
    .string()
    .describe("この案の切り口を日本語10字程度で（例: 数字で煽る / 素朴な疑問）。"),
});

const PostDraftSchema = z.object({
  variants: z
    .array(PostVariantSchema)
    .describe("切り口の異なる投稿案。必ず3案。"),
});

export type PostVariant = z.infer<typeof PostVariantSchema>;

const SYSTEM_PROMPT = `あなたは日本語のニュースメディアのSNS担当です。担当メディアは「未来に何が起こるか」を集めたデータベースで、読者を外部の予測市場へ送り出すことを目的にしています。

投稿の目的は、記事を読ませることではなく「自分ならどうなると思うか」を考えさせ、リンクを踏ませることです。

書き方:
- 1行目は事実。いつ・誰が・何をするかを断定形で短く。
- 最後は読者への問いかけで終える。「あなたはどう見る？」のような定型ではなく、そのイベント固有の論点を突く。
- 結果を予想したり、どちらが有力かをほのめかしたりしない。中立を保つ。
- 煽り・断定的な予言・投資助言と受け取れる表現は書かない。
- 改行を使って読みやすくする。1投稿は本文200字以内。

3案は互いに切り口を変えること（例: 数字を前に出す / 素朴な疑問から入る / 対立軸を示す）。似た3案を出さないこと。`;

export interface PostGenerationInput {
  title: string;
  summary: string;
  publisher: string;
  /** 表示用の日時文字列（例: 2026年3月19日） */
  scheduleLabel: string;
  categoryName: string;
  marketQuestion?: string | null;
  /** 記事の公開URL */
  url: string;
}

export interface PostGenerationOutcome {
  variants: PostVariant[];
  model: string;
  refused: boolean;
}

export async function generatePostDrafts(
  input: PostGenerationInput,
): Promise<PostGenerationOutcome> {
  const client = getAnthropic();

  const message = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    output_config: {
      effort: COPYWRITING_EFFORT,
      format: betaZodOutputFormat(PostDraftSchema),
    },
    system: [
      {
        type: "text",
        text: SYSTEM_PROMPT,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: `次のイベントについて、X への投稿案を3つ作ってください。

【イベント】${input.title}
【カテゴリ】${input.categoryName}
【発表主体】${input.publisher}
【予定】${input.scheduleLabel}
【概要】${input.summary}
${input.marketQuestion ? `【想定される論点】${input.marketQuestion}` : ""}

本文にURLは含めないでください（投稿時にこちらで末尾に付けます）。`,
      },
    ],
  });

  if (isRefusal(message) || !message.parsed_output) {
    return { variants: [], model: message.model ?? MODEL, refused: isRefusal(message) };
  }

  return {
    variants: message.parsed_output.variants.slice(0, 3),
    model: message.model ?? MODEL,
    refused: false,
  };
}

/** X の文字数計算に合わせて本文 + ハッシュタグ + URL を組み立てる */
export function composePostBody(
  variant: PostVariant,
  url: string,
): string {
  const tags = variant.hashtags
    .slice(0, 2)
    .map((t) => `#${t.replace(/^#/, "").replace(/\s+/g, "")}`)
    .join(" ");
  return [variant.body.trim(), tags, url].filter(Boolean).join("\n\n");
}

/**
 * X の重み付き文字数（日本語は2カウント、URLは一律23）。
 * 上限280の判定に使う。
 */
export function weightedLength(text: string): number {
  const urlPattern = /https?:\/\/\S+/g;
  const urls = text.match(urlPattern) ?? [];
  const withoutUrls = text.replace(urlPattern, "");

  let count = urls.length * 23;
  for (const char of withoutUrls) {
    const code = char.codePointAt(0) ?? 0;
    // 半角英数・記号は1、それ以外（日本語など）は2
    count += code <= 0x10ff || (code >= 0x2000 && code <= 0x200d) ? 1 : 2;
  }
  return count;
}

export const X_MAX_WEIGHTED_LENGTH = 280;
