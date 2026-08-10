"use client";

import { useActionState } from "react";
import { generatePostsAction, type ActionState } from "../actions";

/** イベント詳細から X 投稿案をAI生成する */
export function GeneratePostsButton({ eventId }: { eventId: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    generatePostsAction,
    null,
  );

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="eventId" value={eventId} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border border-accent-600 px-4 py-2 text-sm font-semibold text-accent-700 transition hover:bg-accent-600 hover:text-white disabled:opacity-50"
      >
        {pending ? "生成中..." : "X投稿案をAIで生成（3案）"}
      </button>
      {state ? (
        <span
          role="status"
          className={`text-sm ${state.ok ? "text-emerald-600" : "text-rose-600"}`}
        >
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
