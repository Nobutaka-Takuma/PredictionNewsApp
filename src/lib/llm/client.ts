import Anthropic from "@anthropic-ai/sdk";

/**
 * Anthropic クライアント（サーバ専用）。
 * API キーは ANTHROPIC_API_KEY から読む。キー未設定でも import 時には落とさず、
 * 実際に呼び出した時点でエラーにする（ビルドや管理画面の閲覧を妨げないため）。
 */
let cached: Anthropic | null = null;

export function getAnthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error(
      "ANTHROPIC_API_KEY が未設定です。イベント抽出とX投稿文生成には API キーが必要です。",
    );
  }
  cached ??= new Anthropic();
  return cached;
}

export function hasAnthropicKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/**
 * 使用モデル。抽出は件数が多いので effort を下げてコストを抑える。
 * Claude Opus 5 は low/medium でも十分な精度が出るため、既定は "low"。
 */
export const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-opus-5";

export const EXTRACTION_EFFORT = (process.env.ANTHROPIC_EXTRACTION_EFFORT ??
  "low") as "low" | "medium" | "high" | "xhigh" | "max";

/** 投稿文の生成は「面白さ」が効くので抽出より少し高めに振る */
export const COPYWRITING_EFFORT = (process.env.ANTHROPIC_COPY_EFFORT ??
  "medium") as "low" | "medium" | "high" | "xhigh" | "max";

/**
 * 安全性分類器が拒否した場合に自動でフォールバックモデルへ回す。
 * 拒否カテゴリに応じて Anthropic 側が適切なモデルを選ぶ "default" を使う。
 */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01" as const;

/** 拒否されたレスポンスかどうか。content を読む前に必ず確認する。 */
export function isRefusal(message: { stop_reason?: string | null }): boolean {
  return message.stop_reason === "refusal";
}
