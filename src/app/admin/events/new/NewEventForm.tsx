"use client";

import { useActionState } from "react";
import { SchedulePrecision } from "@/lib/constants";
import { createEventAction, type ActionState } from "../../actions";

const FIELD =
  "w-full rounded-lg border border-ink-300 px-3 py-2 text-sm focus:border-accent-500";
const LABEL = "mb-1 block text-xs font-semibold text-ink-700";

export function NewEventForm({
  categories,
}: {
  categories: Array<{ id: string; name: string }>;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    createEventAction,
    null,
  );

  return (
    <form action={formAction} className="space-y-5">
      <div>
        <label className={LABEL} htmlFor="title">
          タイトル
        </label>
        <input id="title" name="title" required className={FIELD} />
      </div>

      <div>
        <label className={LABEL} htmlFor="summary">
          要約
        </label>
        <textarea
          id="summary"
          name="summary"
          required
          rows={3}
          className={FIELD}
        />
      </div>

      <div>
        <label className={LABEL} htmlFor="body">
          本文
        </label>
        <textarea id="body" name="body" rows={6} className={FIELD} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="scheduledAt">
            予定日時（JST）
          </label>
          <input
            id="scheduledAt"
            name="scheduledAt"
            type="datetime-local"
            required
            className={FIELD}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="scheduledPrecision">
            日時の確度
          </label>
          <select
            id="scheduledPrecision"
            name="scheduledPrecision"
            defaultValue={SchedulePrecision.DAY}
            className={FIELD}
          >
            <option value={SchedulePrecision.EXACT}>時刻まで判明</option>
            <option value={SchedulePrecision.DAY}>日まで</option>
            <option value={SchedulePrecision.MONTH}>月まで</option>
            <option value={SchedulePrecision.QUARTER}>四半期まで</option>
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="publisher">
            発表主体
          </label>
          <input id="publisher" name="publisher" required className={FIELD} />
        </div>
        <div>
          <label className={LABEL} htmlFor="primaryUrl">
            一次情報URL
          </label>
          <input
            id="primaryUrl"
            name="primaryUrl"
            type="url"
            required
            className={FIELD}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="categoryId">
            カテゴリ
          </label>
          <select id="categoryId" name="categoryId" required className={FIELD}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL} htmlFor="importance">
            重要度 (1-5)
          </label>
          <input
            id="importance"
            name="importance"
            type="number"
            min={1}
            max={5}
            defaultValue={3}
            className={FIELD}
          />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-ink-900 px-5 py-2 text-sm font-semibold text-white hover:bg-ink-800 disabled:opacity-50"
        >
          {pending ? "作成中..." : "承認待ちとして作成"}
        </button>
        {state && !state.ok ? (
          <span role="alert" className="text-sm text-rose-600">
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
