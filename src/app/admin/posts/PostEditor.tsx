"use client";

import { useActionState, useState } from "react";
import {
  X_MAX_WEIGHTED_LENGTH,
  weightedLength,
} from "@/lib/llm/social-copy";
import { PostStatus } from "@/lib/constants";
import { updatePostAction, type ActionState } from "../actions";

export interface PostEditorData {
  id: string;
  body: string;
  status: string;
  scheduledAtLocal: string;
  eventTitle: string;
  eventId: string;
  error: string | null;
  externalId: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "下書き",
  SCHEDULED: "予約済み",
  POSTED: "投稿済み",
  FAILED: "失敗",
  CANCELED: "取消",
};

export function PostEditor({ post }: { post: PostEditorData }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    updatePostAction,
    null,
  );
  const [body, setBody] = useState(post.body);

  const length = weightedLength(body);
  const over = length > X_MAX_WEIGHTED_LENGTH;
  const locked = post.status === PostStatus.POSTED;

  return (
    <form
      action={formAction}
      className="rounded-xl border border-ink-200 bg-white p-4"
    >
      <input type="hidden" name="id" value={post.id} />
      <input type="hidden" name="status" value={post.status} />

      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`rounded px-2 py-0.5 font-medium ${
            post.status === "POSTED"
              ? "bg-emerald-50 text-emerald-700"
              : post.status === "SCHEDULED"
                ? "bg-sky-50 text-sky-700"
                : post.status === "FAILED"
                  ? "bg-rose-50 text-rose-700"
                  : "bg-ink-100 text-ink-600"
          }`}
        >
          {STATUS_LABEL[post.status] ?? post.status}
        </span>
        <span className="text-ink-500">{post.eventTitle}</span>
        {post.externalId ? (
          <a
            href={`https://x.com/i/status/${post.externalId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto text-accent-600 hover:underline"
          >
            投稿を見る ↗
          </a>
        ) : null}
      </div>

      <textarea
        name="body"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={6}
        disabled={locked}
        className="w-full rounded-lg border border-ink-300 px-3 py-2 text-sm disabled:bg-ink-100"
      />

      <div className="mt-1 flex items-center justify-between text-xs">
        <span className={over ? "font-semibold text-rose-600" : "text-ink-500"}>
          {length} / {X_MAX_WEIGHTED_LENGTH}
          {over ? "（上限超過）" : ""}
        </span>
        {post.error ? (
          <span className="text-rose-600">{post.error}</span>
        ) : null}
      </div>

      {!locked ? (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor={`sched-${post.id}`}
              className="mb-1 block text-xs font-semibold text-ink-700"
            >
              投稿日時（JST）
            </label>
            <input
              id={`sched-${post.id}`}
              name="scheduledAt"
              type="datetime-local"
              defaultValue={post.scheduledAtLocal}
              className="rounded-lg border border-ink-300 px-3 py-1.5 text-sm"
            />
          </div>

          <button
            type="submit"
            name="intent"
            value="save"
            disabled={pending || over}
            className="rounded-lg border border-ink-200 px-3 py-1.5 text-sm hover:bg-ink-100 disabled:opacity-50"
          >
            保存
          </button>
          <button
            type="submit"
            name="intent"
            value="schedule"
            disabled={pending || over}
            className="rounded-lg bg-ink-900 px-4 py-1.5 text-sm font-semibold text-white hover:bg-ink-800 disabled:opacity-50"
          >
            予約する
          </button>
          {post.status === PostStatus.SCHEDULED ? (
            <button
              type="submit"
              name="intent"
              value="cancel"
              disabled={pending}
              className="rounded-lg border border-ink-200 px-3 py-1.5 text-sm text-ink-500 hover:bg-ink-100"
            >
              予約取消
            </button>
          ) : null}

          {state ? (
            <span
              role="status"
              className={`text-sm ${state.ok ? "text-emerald-600" : "text-rose-600"}`}
            >
              {state.message}
            </span>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
