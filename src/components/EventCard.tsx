import Link from "next/link";
import { formatCountdown, formatSchedule } from "@/lib/datetime";
import { eventPath } from "@/lib/site";

export interface EventCardData {
  id: string;
  slug: string;
  title: string;
  summary: string;
  scheduledAt: Date;
  scheduledPrecision: string;
  isTentative: boolean;
  publisher: string;
  importance: number;
  marketUrl: string | null;
  category: { name: string; slug: string; colorToken: string };
}

const COLOR_CLASSES: Record<string, string> = {
  rose: "bg-rose-50 text-rose-700 ring-rose-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  sky: "bg-sky-50 text-sky-700 ring-sky-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
};

export function CategoryBadge({
  name,
  colorToken,
}: {
  name: string;
  colorToken: string;
}) {
  const classes = COLOR_CLASSES[colorToken] ?? COLOR_CLASSES.slate;
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${classes}`}
    >
      {name}
    </span>
  );
}

export function EventCard({ event }: { event: EventCardData }) {
  const countdown = formatCountdown(event.scheduledAt);

  return (
    <article className="group relative rounded-xl border border-ink-200 bg-white p-5 transition hover:border-ink-300 hover:shadow-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <CategoryBadge
          name={event.category.name}
          colorToken={event.category.colorToken}
        />
        <span className="text-xs font-medium text-ink-500">
          {formatSchedule(event.scheduledAt, event.scheduledPrecision, {
            withWeekday: true,
          })}
        </span>
        {event.isTentative ? (
          <span className="text-xs text-ink-400">（予定・変更あり）</span>
        ) : null}
        <span className="ml-auto rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-600">
          {countdown}
        </span>
      </div>

      <h3 className="mb-1.5 text-lg font-bold tracking-tight">
        {/* カード全体をクリック可能にしつつ、リンクは見出しに置いて読み上げを自然にする */}
        <Link href={eventPath(event.slug)} className="after:absolute after:inset-0">
          {event.title}
        </Link>
      </h3>

      <p className="mb-3 line-clamp-2 text-sm leading-relaxed text-ink-600">
        {event.summary}
      </p>

      <div className="flex items-center gap-3 text-xs text-ink-500">
        <span>{event.publisher}</span>
        {event.marketUrl ? (
          <span className="relative z-10 rounded bg-accent-500/10 px-2 py-0.5 font-medium text-accent-700">
            予想できる
          </span>
        ) : null}
      </div>
    </article>
  );
}
