import { createHash } from "node:crypto";

/**
 * 日本語テキストの正規化。重複排除と slug 生成の土台。
 * 全角/半角、丸数字、装飾括弧などの表記ゆれを吸収する。
 */
export function normalizeText(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[　\s]+/g, " ")
    .trim();
}

/** ニュースタイトル頭の装飾（【お知らせ】【重要】など）を落とす */
const DECORATION_PREFIX = /^\s*[【\[（(]\s*[^】\])）]{0,12}\s*[】\])）]\s*/;

/** 重複判定用にタイトルを比較可能な形へ潰す */
export function canonicalizeTitle(title: string): string {
  let t = normalizeText(title);
  // 装飾括弧は複数ついていることがあるので繰り返し剥がす
  for (let i = 0; i < 3 && DECORATION_PREFIX.test(t); i++) {
    t = t.replace(DECORATION_PREFIX, "");
  }
  return t
    .replace(/について$|のお知らせ$|の件$/g, "")
    .replace(/[「」『』"'`,.、。・:：;；!！?？\-—–ー/／\\|]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

export function sha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * イベントの一意キー。
 * 「同じ発表主体が、同じ日に、同じ内容を告知している」なら同一イベントとみなす。
 */
export function buildDedupeKey(params: {
  publisher: string;
  title: string;
  /** JST の YYYY-MM-DD */
  dateKey: string;
}): string {
  const canonical = [
    canonicalizeTitle(params.publisher),
    canonicalizeTitle(params.title),
    params.dateKey,
  ].join("|");
  return sha256(canonical).slice(0, 40);
}

/** 文字bigram集合 */
function bigrams(s: string): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  if (s.length === 1) set.add(s);
  return set;
}

/**
 * Dice 係数による類似度 (0〜1)。
 * ハッシュ一致では拾えない「表現違いの同一イベント」を検出するために使う。
 */
export function similarity(a: string, b: string): number {
  const A = bigrams(canonicalizeTitle(a));
  const B = bigrams(canonicalizeTitle(b));
  if (A.size === 0 || B.size === 0) return a === b ? 1 : 0;
  let overlap = 0;
  for (const g of A) if (B.has(g)) overlap++;
  return (2 * overlap) / (A.size + B.size);
}

/** 近似重複とみなすしきい値。運用しながら調整する前提。 */
export const DUPLICATE_SIMILARITY_THRESHOLD = 0.82;

const SLUG_STRIP = /[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Latin}0-9ー]+/gu;

/**
 * SEO 用 slug。日本語を残したまま URL に使える形にする。
 * （日本語 slug は percent-encode されるが、検索エンジンはデコードして扱う）
 */
export function slugifyTitle(title: string, dateKey: string): string {
  const base = normalizeText(title)
    .replace(DECORATION_PREFIX, "")
    .replace(SLUG_STRIP, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const safeBase = base.length > 0 ? base : "event";
  return `${safeBase}-${dateKey}`.toLowerCase();
}

/** slug 衝突時に一意になるまで連番を振る */
export async function uniqueSlug(
  candidate: string,
  exists: (slug: string) => Promise<boolean>,
): Promise<string> {
  if (!(await exists(candidate))) return candidate;
  for (let i = 2; i < 50; i++) {
    const next = `${candidate}-${i}`;
    if (!(await exists(next))) return next;
  }
  return `${candidate}-${Date.now().toString(36)}`;
}

/** 文字列を指定長で丸める（要約・meta description 用） */
export function truncate(input: string, max: number): string {
  const t = normalizeText(input);
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}
