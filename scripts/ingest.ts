/**
 * 収集バッチを手元から実行する。
 *
 *   npm run ingest                      … 全ソースを巡回
 *   npm run ingest -- --kind=CALENDAR   … 予定表だけ（今週・来週を埋める用）
 *   npm run ingest -- --dry-run         … DBに書かず、何件取れるかだけ見る
 *   npm run ingest -- --max=5           … 1ソースあたり5件まで（LLMコストの試算用）
 *   npm run ingest -- --source=<id>
 */
try {
  process.loadEnvFile();
} catch {
  /* 環境変数が直接注入されている場合 */
}

import { runIngest } from "../src/lib/ingest/pipeline";

function flag(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.split("=")[1];
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const max = flag("max");
  const sourceId = flag("source");
  const kind = flag("kind");

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error(
      "ANTHROPIC_API_KEY が未設定です。.env に設定してから実行してください。",
    );
    process.exit(1);
  }

  console.log(
    `収集を開始します${dryRun ? "（dry-run: DBには書き込みません）" : ""}...`,
  );

  const started = Date.now();
  const summary = await runIngest({
    dryRun,
    sourceId,
    kind,
    maxItemsPerSource: max ? Number(max) : undefined,
  });

  console.log("\n=== 結果 ===");
  console.log(`ソース数        : ${summary.sources}`);
  console.log(`取得記事        : ${summary.itemsFetched}`);
  console.log(`抽出成功        : ${summary.itemsExtracted}`);
  console.log(`新規イベント    : ${summary.eventsCreated}`);
  console.log(`更新イベント    : ${summary.eventsUpdated}`);
  console.log(`重複スキップ    : ${summary.duplicates}`);
  console.log(`安全性による拒否: ${summary.refusals}`);
  console.log(`所要時間        : ${((Date.now() - started) / 1000).toFixed(1)}秒`);

  if (summary.errors.length > 0) {
    console.log(`\nエラー ${summary.errors.length}件:`);
    for (const e of summary.errors.slice(0, 20)) console.log(`  - ${e}`);
  }

  if (!dryRun) {
    console.log(
      "\n収集されたイベントは承認待ち(DRAFT)です。/admin/events で確認してください。",
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .then(() => process.exit(0));
