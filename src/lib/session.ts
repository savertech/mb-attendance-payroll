// Signed session cookie: "<accountId>.<sessionVersion>.<expiry>.<hmac>".
// The account and version are checked against the database on every request (see middleware.ts),
// so changing a password or deactivating an account signs out its other sessions.

import { cookieName } from "./cookie-name";

export const SESSION_COOKIE = cookieName("mb_session");
const TTL_SECONDS = 12 * 3600;

const enc = new TextEncoder();

async function hmac(data: string): Promise<string> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) throw new Error("SESSION_SECRET must be set (16+ chars)");
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createSession(accountId: string, version: number): Promise<{ value: string; maxAge: number }> {
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const payload = `${accountId}.${version}.${exp}`;
  return { value: `${payload}.${await hmac(payload)}`, maxAge: TTL_SECONDS };
}

export interface SessionClaims {
  accountId: string;
  version: number;
}

/** Checks the signature and expiry only. Use getAccount() in src/lib/accounts.ts for the full check. */
export async function verifySession(value: string | undefined): Promise<SessionClaims | null> {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [accountId, version, exp, sig] = parts;
  if (Number(exp) < Date.now() / 1000) return null;
  const expected = await hmac(`${accountId}.${version}.${exp}`);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0 ? { accountId, version: Number(version) } : null;
}

/** `secure` comes from isSecureRequest() (src/lib/cookie-secure.ts): true when the request is HTTPS. */
export const cookieOptions = (maxAge: number, secure: boolean) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  maxAge,
  path: "/",
});

/** Constant-time string compare. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
