import type { Metadata } from "next";
import Link from "next/link";
import { isAuthenticated } from "@/lib/auth";
import { logoutAction } from "./actions";

export const metadata: Metadata = {
  title: "管理画面",
  robots: { index: false, follow: false },
};

const NAV = [
  { href: "/admin", label: "ダッシュボード" },
  { href: "/admin/events", label: "イベント" },
  { href: "/admin/posts", label: "X投稿" },
  { href: "/admin/sources", label: "収集ソース" },
  { href: "/admin/analytics", label: "分析" },
];

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const authed = await isAuthenticated();

  return (
    <div className="-mx-4 -my-8 min-h-screen bg-white px-4 py-8">
      {authed ? (
        <div className="mx-auto mb-8 flex max-w-5xl flex-wrap items-center gap-2 border-b border-ink-200 pb-4">
          <span className="mr-2 text-sm font-bold">管理画面</span>
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-lg px-3 py-1.5 text-sm text-ink-600 transition hover:bg-ink-100 hover:text-ink-900"
            >
              {item.label}
            </Link>
          ))}
          <form action={logoutAction} className="ml-auto">
            <button
              type="submit"
              className="rounded-lg border border-ink-200 px-3 py-1.5 text-sm text-ink-600 transition hover:bg-ink-100"
            >
              ログアウト
            </button>
          </form>
        </div>
      ) : null}
      <div className="mx-auto max-w-5xl">{children}</div>
    </div>
  );
}
