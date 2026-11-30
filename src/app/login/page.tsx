import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, safeEqual, SESSION_COOKIE } from "@/lib/session";

async function login(formData: FormData) {
  "use server";
  const pw = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/");
  const expected = process.env.ADMIN_PASSWORD ?? "";
  if (!expected || !safeEqual(pw, expected)) redirect(`/login?error=1&next=${encodeURIComponent(next)}`);
  const s = await createSession();
  (await cookies()).set(SESSION_COOKIE, s.value, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: s.maxAge, path: "/",
  });
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const sp = await searchParams;
  return (
    <form action={login} className="login card">
      <h1>Sign in</h1>
      <input type="hidden" name="next" value={sp.next ?? "/"} />
      <label>Admin password<input type="password" name="password" autoFocus required /></label>
      {sp.error && <p className="error">Wrong password.</p>}
      <button type="submit">Sign in</button>
    </form>
  );
}
