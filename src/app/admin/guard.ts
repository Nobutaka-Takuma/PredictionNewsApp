import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth";

/** 管理画面の全ページ・全アクションの入口で呼ぶ認証ガード */
export async function requireAdmin(): Promise<void> {
  if (!(await isAuthenticated())) {
    redirect("/admin/login");
  }
}
