import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * テスト用の使い捨て SQLite を用意する。
 *
 * このモジュールは src/lib/db.ts より **先に import すること**。
 * db.ts は遅延初期化なので import 順さえ守れば DATABASE_URL が反映される。
 */
const dir = mkdtempSync(join(tmpdir(), "fedb-test-"));
const dbPath = join(dir, "test.db");

process.env.DATABASE_URL = `file:${dbPath}`;

execFileSync(
  "npx",
  ["prisma", "db", "push", "--url", process.env.DATABASE_URL],
  { stdio: "pipe" },
);

export function cleanupTestDb(): void {
  rmSync(dir, { recursive: true, force: true });
}

export const testDatabaseUrl = process.env.DATABASE_URL;
