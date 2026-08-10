import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="mb-3 text-2xl font-bold">ページが見つかりません</h1>
      <p className="mb-8 text-sm text-ink-500">
        URLが変更されたか、イベントが取り下げられた可能性があります。
      </p>
      <Link
        href="/events"
        className="rounded-lg bg-ink-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-ink-800"
      >
        イベント一覧へ
      </Link>
    </div>
  );
}
