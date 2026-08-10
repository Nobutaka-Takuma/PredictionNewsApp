import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * 管理画面(CMS)の認証。社内数名が使う前提の最小構成。
 * ADMIN_PASSWORD と ADMIN_SESSION_SECRET を突き合わせ、
 * 署名付き Cookie でセッションを保持する（DB もライブラリも使わない）。
 *
 * 外部公開する運用に移る際は、ここを SSO / IdP に置き換える。
 */

const COOKIE_NAME = "fedb_admin";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12時間

function secret(): string {
  const s = process.env.ADMIN_SESSION_SECRET;
  if (!s || s.length < 16) {
    throw new Error(
      "ADMIN_SESSION_SECRET が未設定、または短すぎます（16文字以上）。",
    );
  }
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function createSessionToken(): string {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = String(expiresAt);
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  if (!safeEqual(signature, sign(payload))) return false;
  const expiresAt = Number(payload);
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

/** パスワード照合。タイミング差で長さを漏らさないようハッシュ同士で比べる。 */
export function checkPassword(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) {
    throw new Error("ADMIN_PASSWORD が未設定です。管理画面にログインできません。");
  }
  const h = (v: string) => createHmac("sha256", secret()).update(v).digest("hex");
  return safeEqual(h(input), h(expected));
}

export async function isAuthenticated(): Promise<boolean> {
  const store = await cookies();
  return verifySessionToken(store.get(COOKIE_NAME)?.value);
}

export async function setSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export const ADMIN_COOKIE_NAME = COOKIE_NAME;

/**
 * cron エンドポイント用の共有シークレット照合。
 * Vercel Cron / GitHub Actions からの呼び出しを想定。
 */
export function checkCronSecret(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    new URL(request.url).searchParams.get("secret") ??
    "";
  if (!header) return false;
  const h = (v: string) => createHmac("sha256", expected).update(v).digest("hex");
  return safeEqual(h(header), h(expected));
}
