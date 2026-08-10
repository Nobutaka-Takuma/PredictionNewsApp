import { createHmac, randomBytes } from "node:crypto";

/**
 * X API v2 への投稿クライアント（OAuth 1.0a User Context）。
 *
 * OAuth 2.0 のリフレッシュトークン運用より、静的な4つの鍵で完結する 1.0a のほうが
 * 「社内の1アカウントから予約投稿する」MVP には合うのでこちらを採用している。
 *
 * 必要な環境変数:
 *   X_API_KEY / X_API_SECRET            … アプリのコンシューマキー
 *   X_ACCESS_TOKEN / X_ACCESS_SECRET    … 投稿するアカウントのアクセストークン
 *
 * 未設定の場合は dry-run として扱い、実際には投稿せずログだけ返す。
 */

const ENDPOINT = "https://api.x.com/2/tweets";

interface Credentials {
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  accessSecret: string;
}

export function getXCredentials(): Credentials | null {
  const { X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET } =
    process.env;
  if (!X_API_KEY || !X_API_SECRET || !X_ACCESS_TOKEN || !X_ACCESS_SECRET) {
    return null;
  }
  return {
    apiKey: X_API_KEY,
    apiSecret: X_API_SECRET,
    accessToken: X_ACCESS_TOKEN,
    accessSecret: X_ACCESS_SECRET,
  };
}

/** RFC3986 パーセントエンコード（OAuth の仕様は encodeURIComponent より厳しい） */
function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function buildAuthHeader(
  method: string,
  url: string,
  credentials: Credentials,
): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: credentials.apiKey,
    oauth_nonce: randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: credentials.accessToken,
    oauth_version: "1.0",
  };

  // JSON ボディのリクエストでは、署名対象に含めるのは OAuth パラメータのみ
  const paramString = Object.keys(oauthParams)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(oauthParams[k]!)}`)
    .join("&");

  const signatureBase = [
    method.toUpperCase(),
    percentEncode(url),
    percentEncode(paramString),
  ].join("&");

  const signingKey = `${percentEncode(credentials.apiSecret)}&${percentEncode(
    credentials.accessSecret,
  )}`;

  const signature = createHmac("sha1", signingKey)
    .update(signatureBase)
    .digest("base64");

  const headerParams: Record<string, string> = {
    ...oauthParams,
    oauth_signature: signature,
  };
  return `OAuth ${Object.keys(headerParams)
    .sort()
    .map((k) => `${percentEncode(k)}="${percentEncode(headerParams[k]!)}"`)
    .join(", ")}`;
}

export interface PostResult {
  ok: boolean;
  /** 投稿された tweet id。dry-run の場合は null。 */
  id: string | null;
  /** 認証情報が無く、実投稿していない場合 true */
  dryRun: boolean;
  error?: string;
}

/** X に1件投稿する */
export async function postTweet(text: string): Promise<PostResult> {
  const credentials = getXCredentials();
  if (!credentials) {
    return {
      ok: true,
      id: null,
      dryRun: true,
      error: "X の認証情報が未設定のため、実投稿はしていません（dry-run）。",
    };
  }

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      authorization: buildAuthHeader("POST", ENDPOINT, credentials),
      "content-type": "application/json",
    },
    body: JSON.stringify({ text }),
  });

  const raw = await res.text();
  if (!res.ok) {
    return {
      ok: false,
      id: null,
      dryRun: false,
      error: `X API ${res.status}: ${raw.slice(0, 500)}`,
    };
  }

  try {
    const json = JSON.parse(raw) as { data?: { id?: string } };
    return { ok: true, id: json.data?.id ?? null, dryRun: false };
  } catch {
    return { ok: true, id: null, dryRun: false };
  }
}
