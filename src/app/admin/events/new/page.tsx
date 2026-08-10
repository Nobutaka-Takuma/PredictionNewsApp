import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdmin } from "../../guard";
import { NewEventForm } from "./NewEventForm";

export const dynamic = "force-dynamic";

export default async function NewEventPage() {
  await requireAdmin();
  const categories = await prisma.category.findMany({
    orderBy: { sortOrder: "asc" },
  });

  return (
    <>
      <div className="mb-6">
        <Link href="/admin/events" className="text-xs text-ink-500 hover:underline">
          ← イベント一覧
        </Link>
        <h1 className="mt-1 text-2xl font-bold">イベントを手動で追加</h1>
        <p className="mt-1 text-sm text-ink-500">
          AIの収集で拾えなかった予定を人手で登録します。作成後は承認待ちになります。
        </p>
      </div>

      <NewEventForm
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
      />
    </>
  );
}
