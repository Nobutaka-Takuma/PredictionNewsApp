/**
 * 初期データ投入。
 *   npm run db:seed
 *
 * - カテゴリ（コンテンツ仮説の検証単位）
 * - 収集ソースの雛形（実在の公開フィード / 一覧ページ）
 * - サンプルイベント数件（API キーなしでも画面を確認できるように）
 */
try {
  process.loadEnvFile();
} catch {
  /* 環境変数が直接注入されている場合 */
}

import { prisma } from "../src/lib/db";
import {
  DEFAULT_CATEGORIES,
  EventStatus,
  SchedulePrecision,
  SourceKind,
} from "../src/lib/constants";
import { buildDedupeKey, slugifyTitle } from "../src/lib/text";
import { jstDateKey } from "../src/lib/datetime";

/**
 * 予定表（CALENDAR）ソース。
 *
 * 「今週・来週」を埋める主戦力。新着情報RSSと違い、最初から予定表として
 * 構造化公開されているページなので歩留まりが桁違いに良い。
 *
 * URL に {{start.*}} / {{end.*}} が入っているものは、実行日を起点に
 * windowDays 日先までの範囲へ展開される（src/lib/ingest/url-template.ts）。
 */
const CALENDAR_SOURCES = [
  {
    name: "e-Stat 公表予定（政府統計横断）",
    // 期間を URL クエリで指定できるのがこのソースの強み。
    // 実行日〜windowDays 日先の公表予定だけを取りに行く。
    url:
      "https://www.e-stat.go.jp/release-calendar" +
      "?startYear={{start.year}}&startMonth={{start.month}}&startDay={{start.day}}" +
      "&endYear={{end.year}}&endMonth={{end.month}}&endDay={{end.day}}",
    kind: SourceKind.CALENDAR,
    publisher: "各府省",
    defaultCategorySlug: "economy",
    windowDays: 14,
  },
  {
    name: "内閣府ESRI 景気統計公表予定",
    url: "https://www.esri.cao.go.jp/jp/stat/stat-schedule.html",
    kind: SourceKind.CALENDAR,
    publisher: "内閣府",
    defaultCategorySlug: "economy",
    windowDays: 30,
  },
  {
    name: "内閣府ESRI 国民経済計算 公表予定",
    url: "https://www.esri.cao.go.jp/jp/sna/kouhyou/kouhyou_top.html",
    kind: SourceKind.CALENDAR,
    publisher: "内閣府",
    defaultCategorySlug: "economy",
    windowDays: 60,
  },
  {
    name: "日本銀行 公表予定",
    url: "https://www.boj.or.jp/about/calendar/index.htm",
    kind: SourceKind.CALENDAR,
    publisher: "日本銀行",
    defaultCategorySlug: "economy",
    windowDays: 30,
  },
  {
    name: "日本銀行 金融政策決定会合の日程",
    url: "https://www.boj.or.jp/mopo/mpmsche_minu/index.htm",
    kind: SourceKind.CALENDAR,
    publisher: "日本銀行",
    defaultCategorySlug: "economy",
    windowDays: 180,
  },
  {
    // 国会日程は前週後半に固まるため、先の予定は存在しない。日次で回す前提。
    name: "衆議院 本会議・委員会等",
    url: "https://www.shugiin.go.jp/internet/index.nsf/html/honkai_top.htm",
    kind: SourceKind.CALENDAR,
    publisher: "衆議院",
    defaultCategorySlug: "politics",
    windowDays: 14,
  },
  {
    name: "参議院 本日の委員会・調査会等",
    url: "https://www.sangiin.go.jp/japanese/joho1/kousei/koho/today/iintoday.htm",
    kind: SourceKind.CALENDAR,
    publisher: "参議院",
    defaultCategorySlug: "politics",
    windowDays: 7,
  },
  {
    name: "FOMC 開催日程（米連邦準備制度）",
    url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
    kind: SourceKind.CALENDAR,
    publisher: "米連邦準備制度理事会",
    defaultCategorySlug: "economy",
    windowDays: 180,
  },
] as const;

/**
 * 新着情報（プレスリリース）系ソース。
 * 未来の予定が本文に埋もれている形式なので歩留まりは落ちるが、
 * 予定表に載らない単発の発表を拾うために併用する。
 */
const SOURCES = [
  {
    name: "日本銀行 公表資料",
    url: "https://www.boj.or.jp/rss/whatsnew.xml",
    kind: SourceKind.RSS,
    publisher: "日本銀行",
    defaultCategorySlug: "economy",
  },
  {
    name: "内閣府 新着情報",
    url: "https://www.cao.go.jp/rss/news.xml",
    kind: SourceKind.RSS,
    publisher: "内閣府",
    defaultCategorySlug: "politics",
  },
  {
    name: "総務省 新着情報",
    url: "https://www.soumu.go.jp/news.rdf",
    kind: SourceKind.RSS,
    publisher: "総務省",
    defaultCategorySlug: "policy",
  },
  {
    name: "金融庁 新着情報",
    url: "https://www.fsa.go.jp/fsaNewsListAll_rss2.xml",
    kind: SourceKind.RSS,
    publisher: "金融庁",
    defaultCategorySlug: "policy",
  },
  {
    name: "経済産業省 新着情報",
    url: "https://www.meti.go.jp/ministry/rss/whatsnew.rdf",
    kind: SourceKind.RSS,
    publisher: "経済産業省",
    defaultCategorySlug: "policy",
  },
  {
    name: "首相官邸 ニュース",
    url: "https://www.kantei.go.jp/rss/index.rdf",
    kind: SourceKind.RSS,
    publisher: "首相官邸",
    defaultCategorySlug: "politics",
  },
  {
    name: "日本取引所グループ 新着情報",
    url: "https://www.jpx.co.jp/rss/news.xml",
    kind: SourceKind.RSS,
    publisher: "日本取引所グループ",
    defaultCategorySlug: "earnings",
  },
] as const;

/** 相対日数で未来日を作る（seed を何度流しても常に「未来」になるように） */
function futureDate(daysAhead: number, hhmm = "00:00"): Date {
  const base = new Date(Date.now() + daysAhead * 86_400_000);
  const key = jstDateKey(base);
  return new Date(`${key}T${hhmm}:00+09:00`);
}

const SAMPLE_EVENTS = [
  {
    title: "日銀 金融政策決定会合（結果公表）",
    summary:
      "日本銀行が金融政策決定会合の結果を公表します。政策金利の据え置きか変更か、市場の関心が集まる回です。",
    body: "日本銀行は金融政策決定会合を開催し、当日の午後に結果を公表します。会合では短期政策金利の水準、国債買い入れの方針などが議論されます。公表後には総裁記者会見が予定されており、次回以降の政策運営についての示唆が注目されます。",
    daysAhead: 12,
    time: "12:00",
    precision: SchedulePrecision.EXACT,
    publisher: "日本銀行",
    categorySlug: "economy",
    primaryUrl: "https://www.boj.or.jp/mopo/mpmsche_minu/index.htm",
    importance: 5,
    tags: "金融政策,日銀,金利",
    marketQuestion: "日銀は今回の会合で政策金利を引き上げるか？",
    marketUrl: null,
  },
  {
    title: "消費者物価指数（全国・生鮮食品を除く総合）公表",
    summary:
      "総務省が全国の消費者物価指数を公表します。日銀の物価目標2%に対して、実績がどこに着地するかが焦点です。",
    body: "総務省統計局が消費者物価指数（CPI）を公表します。生鮮食品を除く総合指数（コアCPI）が前年同月比で何％になるかが、金融政策の行方を占う材料として注目されます。エネルギー価格や食料品の値上げ、円相場の影響が指数に反映されるタイミングでもあります。",
    daysAhead: 5,
    time: "08:30",
    precision: SchedulePrecision.EXACT,
    publisher: "総務省",
    categorySlug: "economy",
    primaryUrl: "https://www.stat.go.jp/data/cpi/index.html",
    importance: 4,
    tags: "物価,CPI,統計",
    marketQuestion: "コアCPIの前年同月比は2.0%を上回るか？",
    marketUrl: null,
  },
  {
    title: "GDP速報（四半期別）公表",
    summary:
      "内閣府が四半期別GDP速報を公表します。プラス成長を維持できるかが景気判断の分かれ目になります。",
    body: "内閣府経済社会総合研究所が四半期別GDP速報（1次速報）を公表します。実質GDPの前期比年率、個人消費、設備投資の動向が示されます。前期がマイナス成長だった場合、2四半期連続のマイナスとなるかどうかが「景気後退」の議論を呼ぶことになります。",
    daysAhead: 21,
    time: "08:50",
    precision: SchedulePrecision.EXACT,
    publisher: "内閣府",
    categorySlug: "economy",
    primaryUrl: "https://www.esri.cao.go.jp/jp/sna/menu.html",
    importance: 4,
    tags: "GDP,景気,統計",
    marketQuestion: "実質GDPは前期比プラス成長になるか？",
    marketUrl: null,
  },
  {
    title: "通常国会 会期末",
    summary:
      "通常国会の会期末を迎えます。会期延長の有無と、継続審議となる法案の扱いが焦点です。",
    body: "通常国会の会期末日です。政府提出法案のうち成立に至らなかったものは、廃案か継続審議かの扱いが決まります。会期延長が行われるかどうかは与野党の攻防次第で、内閣の政権運営にも影響します。会期末前後は内閣不信任案の提出が取り沙汰されることもあります。",
    daysAhead: 40,
    precision: SchedulePrecision.DAY,
    publisher: "衆議院",
    categorySlug: "politics",
    primaryUrl: "https://www.shugiin.go.jp/",
    importance: 4,
    tags: "国会,法案,政治日程",
    marketQuestion: "通常国会の会期は延長されるか？",
    marketUrl: null,
    isTentative: true,
  },
  {
    title: "改正法 施行日",
    summary:
      "昨年成立した改正法が施行されます。事業者に新しい対応義務が生じるため、実務への影響が広く及びます。",
    body: "改正法の施行日です。施行にあわせて政令・省令とガイドラインが適用され、対象となる事業者には体制整備や届出などの対応が求められます。経過措置の有無、違反時の罰則の内容が実務上の関心事となります。",
    daysAhead: 63,
    precision: SchedulePrecision.DAY,
    publisher: "内閣官房",
    categorySlug: "policy",
    primaryUrl: "https://www.e-gov.go.jp/",
    importance: 3,
    tags: "法改正,施行,規制",
    marketQuestion: "施行日までに関連ガイドラインは公表されるか？",
    marketUrl: null,
  },
  {
    title: "主要企業の四半期決算発表シーズン開始",
    summary:
      "上場企業の四半期決算発表が本格化します。通期見通しの上方修正・下方修正が相次ぐ時期です。",
    body: "東証プライム上場企業を中心に、四半期決算の発表が集中します。売上・営業利益の実績に加え、通期業績予想の修正が発表されるかどうかが株価の変動要因になります。為替前提の置き直しや、原材料価格の転嫁状況にも注目が集まります。",
    daysAhead: 30,
    precision: SchedulePrecision.MONTH,
    publisher: "日本取引所グループ",
    categorySlug: "earnings",
    primaryUrl: "https://www.jpx.co.jp/listing/event-schedules/index.html",
    importance: 3,
    tags: "決算,IR,株式",
    marketQuestion: "主要企業の過半数が通期予想を上方修正するか？",
    marketUrl: null,
    isTentative: true,
  },
] as const;

async function main() {
  console.log("カテゴリを投入中...");
  for (const category of DEFAULT_CATEGORIES) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      create: { ...category },
      update: {
        name: category.name,
        description: category.description,
        sortOrder: category.sortOrder,
        colorToken: category.colorToken,
      },
    });
  }

  console.log("収集ソースを投入中...");
  for (const source of CALENDAR_SOURCES) {
    await prisma.source.upsert({
      where: { url: source.url },
      create: { ...source },
      update: {
        name: source.name,
        publisher: source.publisher,
        kind: source.kind,
        windowDays: source.windowDays,
      },
    });
  }
  for (const source of SOURCES) {
    await prisma.source.upsert({
      where: { url: source.url },
      create: { ...source },
      update: { name: source.name, publisher: source.publisher },
    });
  }

  console.log("サンプルイベントを投入中...");
  const categories = await prisma.category.findMany();
  const bySlug = new Map(categories.map((c) => [c.slug, c]));

  for (const [index, sample] of SAMPLE_EVENTS.entries()) {
    const category = bySlug.get(sample.categorySlug);
    if (!category) continue;

    const scheduledAt = futureDate(
      sample.daysAhead,
      "time" in sample && sample.time ? sample.time : "00:00",
    );
    const dateKey = jstDateKey(scheduledAt);
    // サンプルの予定日は実行日からの相対で決まるため、日付を含む dedupeKey を
    // 使うと seed を回すたびに別イベントとして増えてしまう。
    // サンプルだけは固定キーにして、日付は更新側で追従させる。
    const dedupeKey = `sample:${index}:${buildDedupeKey({
      publisher: sample.publisher,
      title: sample.title,
      dateKey: "fixed",
    }).slice(0, 16)}`;

    await prisma.event.upsert({
      where: { dedupeKey },
      create: {
        slug: slugifyTitle(sample.title, dateKey),
        title: sample.title,
        summary: sample.summary,
        body: sample.body,
        scheduledAt,
        scheduledPrecision: sample.precision,
        isTentative: "isTentative" in sample ? Boolean(sample.isTentative) : false,
        publisher: sample.publisher,
        primaryUrl: sample.primaryUrl,
        marketUrl: sample.marketUrl,
        marketQuestion: sample.marketQuestion,
        status: EventStatus.PUBLISHED,
        publishedAt: new Date(),
        importance: sample.importance,
        tags: sample.tags,
        dedupeKey,
        categoryId: category.id,
      },
      // 何度流しても「常に未来の予定」であり続けるように日付と slug を更新する
      update: {
        slug: slugifyTitle(sample.title, dateKey),
        scheduledAt,
      },
    });
  }

  const counts = {
    categories: await prisma.category.count(),
    sources: await prisma.source.count(),
    events: await prisma.event.count(),
  };
  console.log("完了:", counts);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
