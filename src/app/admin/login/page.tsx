import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (await isAuthenticated()) redirect("/admin");

  return (
    <div className="mx-auto max-w-sm py-16">
      <h1 className="mb-2 text-2xl font-bold">管理画面</h1>
      <p className="mb-6 text-sm text-ink-500">
        社内用です。パスワードを入力してください。
      </p>
      <LoginForm />
    </div>
  );
}
