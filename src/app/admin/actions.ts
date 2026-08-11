"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import {
  EventStatus,
  PostStatus,
  SchedulePrecision,
  SourceKind,
} from "@/lib/constants";
import {
  checkPassword,
  clearSessionCookie,
  setSessionCookie,
} from "@/lib/auth";
import { fromDatetimeLocalValue, formatSchedule } from "@/lib/datetime";
import { slugifyTitle, truncate, uniqueSlug } from "@/lib/text";
import { jstDateKey } from "@/lib/datetime";
import { eventPath, eventUrl } from "@/lib/site";
import {
  composePostBody,
  generatePostDrafts,
} from "@/lib/llm/social-copy";
import { resolveUrlTemplate } from "@/lib/ingest/url-template";
import { requireAdmin } from "./guard";

export type ActionState = { ok: boolean; message: string } | null;

/* ------------------------------------------------------------------ 認証 */

export async function loginAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const password = String(formData.get("password") ?? "");
  if (!password) return { ok: false, message: "パスワードを入力してください。" };

  try {
    if (!checkPassword(password)) {
      return { ok: false, message: "パスワードが違います。" };
    }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "設定エラーです。",
    };
  }

  await setSessionCookie();
  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  await clearSessionCookie();
  redirect("/admin/login");
}

/* ------------------------------------------------------- イベントの編集 */

/**
 * イベントの更新。
 * 予測市場 URL の紐付けは MVP の中核作業なので、ここが CMS で一番使う画面になる。
 */
export async function updateEventAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, message: "イベントIDがありません。" };

  const title = String(formData.get("title") ?? "").trim();
  const summary = String(formData.get("summary") ?? "").trim();
  if (!title || !summary) {
    return { ok: false, message: "タイトルと要約は必須です。" };
  }

  const marketUrl = String(formData.get("marketUrl") ?? "").trim();
  if (marketUrl && !/^https?:\/\//i.test(marketUrl)) {
    return { ok: false, message: "予測市場URLは http(s) で始めてください。" };
  }

  const primaryUrl = String(formData.get("primaryUrl") ?? "").trim();
  if (!/^https?:\/\//i.test(primaryUrl)) {
    return { ok: false, message: "一次情報URLは http(s) で始めてください。" };
  }

  const scheduledAtRaw = String(formData.get("scheduledAt") ?? "");
  const scheduledAt = scheduledAtRaw
    ? fromDatetimeLocalValue(scheduledAtRaw)
    : null;
  if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
    return { ok: false, message: "予定日時の形式が正しくありません。" };
  }

  const status = String(formData.get("status") ?? EventStatus.DRAFT);
  const current = await prisma.event.findUnique({ where: { id } });
  if (!current) return { ok: false, message: "イベントが見つかりません。" };

  await prisma.event.update({
    where: { id },
    data: {
      title: truncate(title, 120),
      summary: truncate(summary, 200),
      body: String(formData.get("body") ?? "").trim() || null,
      scheduledAt,
      scheduledPrecision: String(
        formData.get("scheduledPrecision") ?? SchedulePrecision.DAY,
      ),
      isTentative: formData.get("isTentative") === "on",
      publisher: String(formData.get("publisher") ?? "").trim(),
      primaryUrl,
      marketUrl: marketUrl || null,
      marketLabel: String(formData.get("marketLabel") ?? "").trim() || null,
      marketQuestion:
        String(formData.get("marketQuestion") ?? "").trim() || null,
      categoryId: String(formData.get("categoryId") ?? current.categoryId),
      importance: Math.min(
        5,
        Math.max(1, Number(formData.get("importance") ?? 3)),
      ),
      tags: String(formData.get("tags") ?? "").trim(),
      status,
      // 初めて公開したときだけ publishedAt を立てる
      publishedAt:
        status === EventStatus.PUBLISHED && !current.publishedAt
          ? new Date()
          : current.publishedAt,
    },
  });

  revalidatePath("/admin/events");
  revalidatePath(eventPath(current.slug));
  revalidatePath("/");
  revalidatePath("/events");

  return { ok: true, message: "保存しました。" };
}

/** 一覧からのワンクリック公開／差し戻し */
export async function setEventStatusAction(formData: FormData): Promise<void> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !Object.values(EventStatus).includes(status as EventStatus)) return;

  const current = await prisma.event.findUnique({ where: { id } });
  if (!current) return;

  await prisma.event.update({
    where: { id },
    data: {
      status,
      publishedAt:
        status === EventStatus.PUBLISHED && !current.publishedAt
          ? new Date()
          : current.publishedAt,
    },
  });

  revalidatePath("/admin/events");
  revalidatePath(eventPath(current.slug));
  revalidatePath("/");
  revalidatePath("/events");
}

/** 手動でイベントを1件作る（AI が拾えない予定を人手で足す用） */
export async function createEventAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const title = String(formData.get("title") ?? "").trim();
  const summary = String(formData.get("summary") ?? "").trim();
  const publisher = String(formData.get("publisher") ?? "").trim();
  const primaryUrl = String(formData.get("primaryUrl") ?? "").trim();
  const categoryId = String(formData.get("categoryId") ?? "");
  const scheduledAtRaw = String(formData.get("scheduledAt") ?? "");

  if (!title || !summary || !publisher || !categoryId || !scheduledAtRaw) {
    return { ok: false, message: "必須項目が入力されていません。" };
  }
  if (!/^https?:\/\//i.test(primaryUrl)) {
    return { ok: false, message: "一次情報URLは http(s) で始めてください。" };
  }

  const scheduledAt = fromDatetimeLocalValue(scheduledAtRaw);
  if (Number.isNaN(scheduledAt.getTime())) {
    return { ok: false, message: "予定日時の形式が正しくありません。" };
  }

  const dateKey = jstDateKey(scheduledAt);
  const slug = await uniqueSlug(
    slugifyTitle(title, dateKey),
    async (candidate) =>
      (await prisma.event.count({ where: { slug: candidate } })) > 0,
  );

  const created = await prisma.event.create({
    data: {
      slug,
      title: truncate(title, 120),
      summary: truncate(summary, 200),
      body: String(formData.get("body") ?? "").trim() || null,
      scheduledAt,
      scheduledPrecision: String(
        formData.get("scheduledPrecision") ?? SchedulePrecision.DAY,
      ),
      publisher,
      primaryUrl,
      categoryId,
      importance: Math.min(
        5,
        Math.max(1, Number(formData.get("importance") ?? 3)),
      ),
      status: EventStatus.DRAFT,
      // 手動作成分は slug をそのまま一意キーに使う
      dedupeKey: `manual:${slug}`,
    },
  });

  revalidatePath("/admin/events");
  redirect(`/admin/events/${created.id}`);
}

/* ---------------------------------------------------------- X 投稿の生成 */

/**
 * AI に投稿案を3つ書かせて DRAFT として保存する。
 * 生成しただけでは投稿されない（予約は別操作）。
 */
export async function generatePostsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const eventId = String(formData.get("eventId") ?? "");
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: { category: true },
  });
  if (!event) return { ok: false, message: "イベントが見つかりません。" };

  try {
    const outcome = await generatePostDrafts({
      title: event.title,
      summary: event.summary,
      publisher: event.publisher,
      scheduleLabel: formatSchedule(
        event.scheduledAt,
        event.scheduledPrecision,
      ),
      categoryName: event.category.name,
      marketQuestion: event.marketQuestion,
      url: eventUrl(event.slug),
    });

    if (outcome.refused) {
      return {
        ok: false,
        message:
          "生成が安全性フィルタにより中断されました。文面を変えて再試行してください。",
      };
    }
    if (outcome.variants.length === 0) {
      return { ok: false, message: "投稿案を生成できませんでした。" };
    }

    await prisma.socialPost.createMany({
      data: outcome.variants.map((variant) => ({
        eventId: event.id,
        body: composePostBody(variant, eventUrl(event.slug)),
        status: PostStatus.DRAFT,
        model: outcome.model,
      })),
    });

    revalidatePath(`/admin/events/${event.id}`);
    revalidatePath("/admin/posts");
    return {
      ok: true,
      message: `投稿案を${outcome.variants.length}件生成しました。`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "生成に失敗しました。",
    };
  }
}

/* ----------------------------------------------------------- 投稿の管理 */

export async function updatePostAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  const body = String(formData.get("body") ?? "").trim();
  if (!id || !body) return { ok: false, message: "本文が空です。" };

  const scheduledAtRaw = String(formData.get("scheduledAt") ?? "");
  const intent = String(formData.get("intent") ?? "save");

  let status = String(formData.get("status") ?? PostStatus.DRAFT);
  let scheduledAt: Date | null = scheduledAtRaw
    ? fromDatetimeLocalValue(scheduledAtRaw)
    : null;

  if (intent === "schedule") {
    if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
      return { ok: false, message: "予約するには投稿日時を入力してください。" };
    }
    status = PostStatus.SCHEDULED;
  }
  if (intent === "cancel") {
    status = PostStatus.CANCELED;
    scheduledAt = null;
  }

  await prisma.socialPost.update({
    where: { id },
    data: { body, status, scheduledAt, error: null },
  });

  revalidatePath("/admin/posts");
  return {
    ok: true,
    message:
      intent === "schedule"
        ? "予約しました。"
        : intent === "cancel"
          ? "予約を取り消しました。"
          : "保存しました。",
  };
}

export async function deletePostAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await prisma.socialPost.delete({ where: { id } });
  revalidatePath("/admin/posts");
}

/* ------------------------------------------------------------ ソース管理 */

export async function createSourceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const url = String(formData.get("url") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const publisher = String(formData.get("publisher") ?? "").trim();
  const kind = String(formData.get("kind") ?? SourceKind.RSS);

  if (!url || !name || !publisher) {
    return { ok: false, message: "名称・URL・発表主体は必須です。" };
  }
  if (!/^https?:\/\//i.test(url)) {
    return { ok: false, message: "URLは http(s) で始めてください。" };
  }
  if (kind === SourceKind.HTML && !String(formData.get("itemSelector") ?? "").trim()) {
    return {
      ok: false,
      message: "HTMLソースには itemSelector（CSSセレクタ）が必要です。",
    };
  }
  if (kind === SourceKind.CALENDAR) {
    // テンプレート変数を展開した結果が URL として妥当かを先に確かめる。
    // 壊れたテンプレートは実行時まで気づけないため、登録時点で弾く。
    try {
      new URL(resolveUrlTemplate(url, { windowDays: 14 }));
    } catch {
      return {
        ok: false,
        message:
          "URLテンプレートを展開した結果が正しいURLになりません。プレースホルダの綴りを確認してください。",
      };
    }
  }

  const exists = await prisma.source.findUnique({ where: { url } });
  if (exists) return { ok: false, message: "そのURLは登録済みです。" };

  const windowDays = Number(formData.get("windowDays") ?? 14);

  await prisma.source.create({
    data: {
      name,
      url,
      kind,
      publisher,
      defaultCategorySlug:
        String(formData.get("defaultCategorySlug") ?? "").trim() || null,
      itemSelector: String(formData.get("itemSelector") ?? "").trim() || null,
      linkSelector: String(formData.get("linkSelector") ?? "").trim() || null,
      contentSelector:
        String(formData.get("contentSelector") ?? "").trim() || null,
      windowDays:
        Number.isFinite(windowDays) && windowDays > 0
          ? Math.min(365, Math.round(windowDays))
          : 14,
    },
  });

  revalidatePath("/admin/sources");
  return { ok: true, message: "ソースを追加しました。" };
}

export async function toggleSourceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const source = await prisma.source.findUnique({ where: { id } });
  if (!source) return;
  await prisma.source.update({
    where: { id },
    data: { enabled: !source.enabled },
  });
  revalidatePath("/admin/sources");
}
