import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { landingFor } from "@/lib/menu-access";
import { login } from "@/lib/accounts";
import { cookieOptions, createSession, SESSION_COOKIE } from "@/lib/session";
import { isSecureRequest } from "@/lib/cookie-secure";
import { InstallApp } from "./install-app";

async function signIn(formData: FormData) {
  "use server";
  const next = String(formData.get("next") ?? "/");
  const res = await login(String(formData.get("username") ?? ""), String(formData.get("password") ?? ""));
  if (!res.ok) redirect(`/login?error=${encodeURIComponent(res.error)}&next=${encodeURIComponent(next)}`);
  const s = await createSession(res.account.id, res.account.sessionVersion);
  (await cookies()).set(SESSION_COOKIE, s.value, cookieOptions(s.maxAge, await isSecureRequest()));
  if (res.account.mustChangePassword) redirect("/account");
  redirect(await landingFor(res.account, next.startsWith("/") && !next.startsWith("//") ? next : "/"));
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const sp = await searchParams;
  return (
    <form action={signIn} className="login card">
      <h1>Sign in</h1>
      <input type="hidden" name="next" value={sp.next ?? "/"} />
      <label>Username<input name="username" autoComplete="username" autoCapitalize="none" autoFocus required /></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
      {sp.error && <p className="error">{sp.error}</p>}
      <button type="submit">Sign in</button>
      <InstallApp />
    </form>
  );
}
