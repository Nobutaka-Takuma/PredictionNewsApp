"use client";

import { useActionState, useState } from "react";
import { SourceKind } from "@/lib/constants";
import { createSourceAction, type ActionState } from "../actions";

const FIELD =
  "w-full rounded-lg border border-ink-300 px-3 py-2 text-sm focus:border-accent-500";
const LABEL = "mb-1 block text-xs font-semibold text-ink-700";

export function AddSourceForm({
  categorySlugs,
}: {
  categorySlugs: Array<{ slug: string; name: string }>;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    createSourceAction,
    null,
  );
  const [kind, setKind] = useState<string>(SourceKind.RSS);

  return (
    <form
      action={formAction}
      className="space-y-4 rounded-xl border border-ink-200 p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="name">
            表示名
          </label>
          <input
            id="name"
            name="name"
            required
            placeholder="日本銀行 公表資料"
            className={FIELD}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="publisher">
            発表主体
          </label>
          <input
            id="publisher"
            name="publisher"
            required
            placeholder="日本銀行"
            className={FIELD}
          />
        </div>
      </div>

      <div>
        <label className={LABEL} htmlFor="url">
          URL（RSSフィード、または一覧ページ）
        </label>
        <input id="url" name="url" type="url" required className={FIELD} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="kind">
            種別
          </label>
          <select
            id="kind"
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className={FIELD}
          >
            <option value={SourceKind.RSS}>RSS / Atom</option>
            <option value={SourceKind.HTML}>HTML一覧ページ</option>
          </select>
        </div>
        <div>
          <label className={LABEL} htmlFor="defaultCategorySlug">
            既定カテゴリ
          </label>
          <select
            id="defaultCategorySlug"
            name="defaultCategorySlug"
            className={FIELD}
          >
            <option value="">（指定しない）</option>
            {categorySlugs.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {kind === SourceKind.HTML ? (
        <div className="grid gap-4 rounded-lg bg-ink-100 p-3 sm:grid-cols-2">
          <div>
            <label className={LABEL} htmlFor="itemSelector">
              itemSelector（一覧の1行を選ぶCSS）
            </label>
            <input
              id="itemSelector"
              name="itemSelector"
              placeholder="ul.news li"
              className={FIELD}
            />
          </div>
          <div>
            <label className={LABEL} htmlFor="linkSelector">
              linkSelector（任意・行内のaタグ）
            </label>
            <input
              id="linkSelector"
              name="linkSelector"
              placeholder="a"
              className={FIELD}
            />
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white hover:bg-ink-800 disabled:opacity-50"
        >
          {pending ? "追加中..." : "ソースを追加"}
        </button>
        {state ? (
          <span
            role="status"
            className={`text-sm ${state.ok ? "text-emerald-600" : "text-rose-600"}`}
          >
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
