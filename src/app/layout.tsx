import type { Metadata } from "next";
import Link from "next/link";
import Script from "next/script";
import { GA_MEASUREMENT_ID, site } from "@/lib/site";
import { prisma } from "@/lib/db";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.name} | ${site.tagline}`,
    template: `%s | ${site.name}`,
  },
  description: site.description,
  openGraph: {
    type: "website",
    locale: site.locale,
    siteName: site.name,
    title: `${site.name} | ${site.tagline}`,
    description: site.description,
  },
  twitter: {
    card: "summary_large_image",
    site: site.twitter || undefined,
  },
  robots: { index: true, follow: true },
};

async function NavCategories() {
  const categories = await prisma.category.findMany({
    orderBy: { sortOrder: "asc" },
    select: { slug: true, name: true },
  });

  return (
    <nav
      aria-label="カテゴリ"
      className="flex gap-1 overflow-x-auto text-sm whitespace-nowrap"
    >
      <Link
        href="/events"
        className="rounded-full px-3 py-1.5 text-ink-600 transition hover:bg-ink-100 hover:text-ink-900"
      >
        すべて
      </Link>
      {categories.map((c) => (
        <Link
          key={c.slug}
          href={`/categories/${c.slug}`}
          className="rounded-full px-3 py-1.5 text-ink-600 transition hover:bg-ink-100 hover:text-ink-900"
        >
          {c.name}
        </Link>
      ))}
    </nav>
  );
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body className="min-h-screen antialiased">
        {GA_MEASUREMENT_ID ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
              strategy="afterInteractive"
            />
            <Script id="ga4-init" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());gtag('config','${GA_MEASUREMENT_ID}');`}
            </Script>
          </>
        ) : null}

        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:px-4 focus:py-2"
        >
          本文へスキップ
        </a>

        <header className="sticky top-0 z-40 border-b border-ink-200 bg-white/85 backdrop-blur">
          <div className="mx-auto max-w-5xl px-4">
            <div className="flex h-14 items-center justify-between gap-4">
              <Link href="/" className="flex items-baseline gap-2">
                <span className="text-lg font-bold tracking-tight">
                  {site.name}
                </span>
                <span className="hidden text-xs text-ink-500 sm:inline">
                  {site.tagline}
                </span>
              </Link>
              <Link
                href="/events"
                className="rounded-full border border-ink-200 px-3 py-1.5 text-xs font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-100"
              >
                イベント一覧
              </Link>
            </div>
            <div className="pb-2">
              <NavCategories />
            </div>
          </div>
        </header>

        <main id="main" className="mx-auto max-w-5xl px-4 py-8">
          {children}
        </main>

        <footer className="mt-16 border-t border-ink-200 bg-white">
          <div className="mx-auto max-w-5xl px-4 py-8 text-sm text-ink-500">
            <p className="mb-3 leading-relaxed">
              {site.name}
              は、公的機関や企業が公表した「これから起こる予定」を集めて掲載しています。
              掲載内容は各一次情報の公表時点のものです。日程は変更されることがあります。
            </p>
            <p className="mb-4 text-xs leading-relaxed text-ink-400">
              本サイトは情報提供を目的としたメディアであり、賭博・投資の勧誘や助言を行うものではありません。
              外部の予測市場へのリンクは参考情報であり、利用可否は各サービスの規約と居住地域の法令をご確認ください。
            </p>
            <div className="flex flex-wrap gap-4">
              <Link href="/events" className="hover:text-ink-800">
                イベント一覧
              </Link>
              <Link href="/feed.xml" className="hover:text-ink-800">
                RSS
              </Link>
              <Link href="/admin" className="hover:text-ink-800">
                管理
              </Link>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
