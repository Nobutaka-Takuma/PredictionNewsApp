import { defineConfig, env } from "@prisma/config";

// Prisma 7 は .env を自動読み込みしないため、ここで明示的に読み込む。
// (Next.js 側は Next 自身が .env を読むので、これは CLI / スクリプト用)
try {
  process.loadEnvFile();
} catch {
  // .env が無い環境（CI など、環境変数が直接注入される場合）は無視する
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
});
