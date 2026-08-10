import { PrismaClient } from "@/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

// Prisma 7 はドライバアダプタ経由で接続する。
// SQLite から Postgres に移行する際は、ここを @prisma/adapter-pg に差し替え、
// prisma/schema.prisma の provider を "postgresql" にする。
function createClient(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL が設定されていません。.env.example をコピーして .env を作成してください。",
    );
  }
  const adapter = new PrismaBetterSqlite3({ url });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

// 開発時のホットリロードでコネクションが増殖しないようグローバルに保持する
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function resolveClient(): PrismaClient {
  globalForPrisma.prisma ??= createClient();
  return globalForPrisma.prisma;
}

/**
 * 遅延初期化した Prisma クライアント。
 *
 * import 時ではなく最初のクエリ時に接続を作る。
 * ES モジュールの import は文より先に評価されるため、CLI スクリプトが
 * `process.loadEnvFile()` を呼ぶ前にこのモジュールが読み込まれてしまう。
 * 即時初期化すると、.env があるのに DATABASE_URL 未設定として落ちる。
 */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = resolveClient();
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
