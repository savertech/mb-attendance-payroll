import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { changePassword, currentAccount, MIN_PASSWORD } from "@/lib/accounts";
import { cookieOptions, createSession, SESSION_COOKIE } from "@/lib/session";
import { isSecureRequest } from "@/lib/cookie-secure";

async function change(formData: FormData) {
  "use server";
  const me = await currentAccount();
  if (!me) redirect("/login");
  const next = String(formData.get("new") ?? "");
  if (next !== String(formData.get("confirm") ?? "")) redirect(`/account?error=${encodeURIComponent("The new passwords don't match.")}`);
  const res = await changePassword(me.id, String(formData.get("current") ?? ""), next);
  if (!res.ok) redirect(`/account?error=${encodeURIComponent(res.error)}`);
  // Other sessions are signed out; keep this one by issuing a fresh cookie.
  const s = await createSession(me.id, res.version);
  (await cookies()).set(SESSION_COOKIE, s.value, cookieOptions(s.maxAge, await isSecureRequest()));
  redirect("/account?saved=1");
}

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const me = await currentAccount();
  if (!me) redirect("/login");
  const sp = await searchParams;
  return (
    <>
      <div className="head"><h1>My account</h1><span className="muted">{me.displayName} · {me.username} · {me.role === "admin" ? "Admin" : "User"}</span></div>
      {me.mustChangePassword && <p className="notice warn-notice">Please choose your own password before continuing.</p>}
      {sp.saved && <p className="notice success">Password changed. You were signed out on other devices.</p>}
      <form action={change} className="card stack narrow">
        <h2>Change password</h2>
        <label>Current password<input type="password" name="current" autoComplete="current-password" required /></label>
        <label>New password<input type="password" name="new" autoComplete="new-password" minLength={MIN_PASSWORD} required /></label>
        <label>Confirm new password<input type="password" name="confirm" autoComplete="new-password" minLength={MIN_PASSWORD} required /></label>
        <p className="muted">At least {MIN_PASSWORD} characters.</p>
        {sp.error && <p className="error">{sp.error}</p>}
        <div><button type="submit">Change password</button></div>
      </form>
    </>
  );
}
