"use client";

import { useActionState } from "react";
import { SchedulePrecision, EventStatus } from "@/lib/constants";
import { updateEventAction, type ActionState } from "../actions";

export interface EventFormData {
  id: string;
  title: string;
  summary: string;
  body: string;
  scheduledAtLocal: string;
  scheduledPrecision: string;
  isTentative: boolean;
  publisher: string;
  primaryUrl: string;
  marketUrl: string;
  marketLabel: string;
  marketQuestion: string;
  categoryId: string;
  importance: number;
  tags: string;
  status: string;
}

const FIELD =
  "w-full rounded-lg border border-ink-300 px-3 py-2 text-sm focus:border-accent-500";
const LABEL = "mb-1 block text-xs font-semibold text-ink-700";

export function EventForm({
  event,
  categories,
}: {
  event: EventFormData;
  categories: Array<{ id: string; name: string }>;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    updateEventAction,
    null,
  );

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="id" value={event.id} />

      <div>
        <label className={LABEL} htmlFor="title">
          タイトル
        </label>
        <input
          id="title"
          name="title"
          defaultValue={event.title}
          required
          className={FIELD}
        />
      </div>

      <div>
        <label className={LABEL} htmlFor="summary">
          要約（一覧・meta description に使用／120〜160字）
        </label>
        <textarea
          id="summary"
          name="summary"
          defaultValue={event.summary}
          required
          rows={3}
          className={FIELD}
        />
      </div>

      <div>
        <label className={LABEL} htmlFor="body">
          本文
        </label>
        <textarea
          id="body"
          name="body"
          defaultValue={event.body}
          rows={8}
          className={FIELD}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={LABEL} htmlFor="scheduledAt">
            予定日時（JST）
          </label>
          <input
            id="scheduledAt"
            name="scheduledAt"
            type="datetime-local"
            defaultValue={event.scheduledAtLocal}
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
            defaultValue={event.scheduledPrecision}
            className={FIELD}
          >
            <option value={SchedulePrecision.EXACT}>時刻まで判明</option>
            <option value={SchedulePrecision.DAY}>日まで</option>
            <option value={SchedulePrecision.MONTH}>月まで</option>
            <option value={SchedulePrecision.QUARTER}>四半期まで</option>
          </select>
        </div>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="isTentative"
              defaultChecked={event.isTentative}
              className="size-4"
            />
            日程は変更の可能性あり
          </label>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="publisher">
            発表主体
          </label>
          <input
            id="publisher"
            name="publisher"
            defaultValue={event.publisher}
            className={FIELD}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="primaryUrl">
            一次情報URL
          </label>
          <input
            id="primaryUrl"
            name="primaryUrl"
            type="url"
            defaultValue={event.primaryUrl}
            required
            className={FIELD}
          />
        </div>
      </div>

      {/* 送客の設定。MVP で一番重要な人手の作業。 */}
      <fieldset className="rounded-xl border border-accent-500/30 bg-accent-500/5 p-4">
        <legend className="px-2 text-sm font-bold text-accent-700">
          予測市場への送客
        </legend>
        <div className="space-y-4">
          <div>
            <label className={LABEL} htmlFor="marketQuestion">
              問いかけ文（CTAの見出しになる）
            </label>
            <input
              id="marketQuestion"
              name="marketQuestion"
              defaultValue={event.marketQuestion}
              placeholder="日銀は今回の会合で政策金利を引き上げるか？"
              className={FIELD}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className={LABEL} htmlFor="marketUrl">
                予測市場URL（空ならCTAは出ません）
              </label>
              <input
                id="marketUrl"
                name="marketUrl"
                type="url"
                defaultValue={event.marketUrl}
                placeholder="https://..."
                className={FIELD}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="marketLabel">
                市場名
              </label>
              <input
                id="marketLabel"
                name="marketLabel"
                defaultValue={event.marketLabel}
                placeholder="Polymarket"
                className={FIELD}
              />
            </div>
          </div>
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-4">
        <div>
          <label className={LABEL} htmlFor="categoryId">
            カテゴリ
          </label>
          <select
            id="categoryId"
            name="categoryId"
            defaultValue={event.categoryId}
            className={FIELD}
          >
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
            defaultValue={event.importance}
            className={FIELD}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="status">
            公開状態
          </label>
          <select
            id="status"
            name="status"
            defaultValue={event.status}
            className={FIELD}
          >
            <option value={EventStatus.DRAFT}>承認待ち</option>
            <option value={EventStatus.PUBLISHED}>公開</option>
            <option value={EventStatus.ARCHIVED}>アーカイブ</option>
          </select>
        </div>
        <div>
          <label className={LABEL} htmlFor="tags">
            タグ（カンマ区切り）
          </label>
          <input
            id="tags"
            name="tags"
            defaultValue={event.tags}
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
          {pending ? "保存中..." : "保存"}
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
