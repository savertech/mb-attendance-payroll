// Dashboard user accounts: sign-in, password changes and account management.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { ensureSupervisorAllStores } from "./supervisor-stores";
import { safeEqual, SESSION_COOKIE, verifySession } from "./session";
import { forgetShortCached, shortCached } from "./short-cache";

/** How long a page may reuse an account lookup. Saves on this PC clear it at once. */
const ACCOUNT_CACHE_MS = 5_000;
const forgetAccounts = () => { forgetShortCached("account:"); forgetShortCached("menus:"); };

export type Role = "admin" | "user" | "supervisor";
export const parseRole = (v: unknown): Role => (v === "admin" || v === "supervisor" ? v : "user");

export interface Account {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  mustChangePassword: boolean;
  sessionVersion: number;
}

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
export const MIN_PASSWORD = 8;

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
}

export function checkPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const got = scryptSync(pw, salt, 64);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

export function passwordProblem(pw: string, username?: string): string | null {
  if (pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 200) return "Password is too long.";
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return "Password must not contain the username.";
  return null;
}

export const validUsername = (u: string) => /^[a-zA-Z0-9._-]{3,32}$/.test(u);

const toAccount = (r: { id: string; username: string; display_name: string; role: Role; must_change_password: boolean; session_version: number }): Account => ({
  id: r.id, username: r.username, displayName: r.display_name, role: r.role, mustChangePassword: r.must_change_password, sessionVersion: r.session_version,
});

/** Full session check: signature, expiry, account active and session not revoked. */
export async function getAccount(cookieValue: string | undefined): Promise<Account | null> {
  const claims = await verifySession(cookieValue).catch(() => null);
  if (!claims || !/^[0-9a-f-]{36}$/i.test(claims.accountId)) return null;
  const accountId = claims.accountId;
  const [r] = await shortCached(`account:${accountId}`, ACCOUNT_CACHE_MS, () => sql<Parameters<typeof toAccount>[0][]>`
    select id, username, display_name, role, must_change_password, session_version
    from accounts where id = ${accountId} and active`);
  return r && r.session_version === claims.version ? toAccount(r) : null;
}

/** For server components and actions. */
export async function currentAccount(): Promise<Account | null> {
  const { cookies } = await import("next/headers");
  return getAccount((await cookies()).get(SESSION_COOKIE)?.value);
}

export type LoginResult = { ok: true; account: Account } | { ok: false; error: string };

export async function login(username: string, password: string): Promise<LoginResult> {
  const bad = { ok: false as const, error: "Wrong username or password." };
  username = username.trim();
  if (!username || !password) return bad;

  // First run: no accounts yet. "admin" + ADMIN_PASSWORD creates the first admin account.
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from accounts`;
  if (n === 0) {
    const bootstrap = process.env.ADMIN_PASSWORD ?? "";
    if (username.toLowerCase() !== "admin" || !bootstrap || !safeEqual(password, bootstrap)) return bad;
    const [r] = await sql<Parameters<typeof toAccount>[0][]>`
      insert into accounts (username, display_name, password_hash, role, must_change_password)
      values ('admin', 'Administrator', ${hashPassword(password)}, 'admin', false)
      on conflict do nothing
      returning id, username, display_name, role, must_change_password, session_version`;
    if (!r) return login(username, password); // another request created it first
    await sql`update accounts set last_login_at = now() where id = ${r.id}`;
    return { ok: true, account: toAccount(r) };
  }

  const [r] = await sql<(Parameters<typeof toAccount>[0] & { password_hash: string; active: boolean; failed_logins: number; locked_until: Date | null })[]>`
    select id, username, display_name, role, must_change_password, session_version, password_hash, active, failed_logins, locked_until
    from accounts where lower(username) = lower(${username})`;
  if (!r) {
    checkPassword(password, `${"0".repeat(32)}:${"0".repeat(128)}`); // same work as a real check
    return bad;
  }
  if (r.locked_until && r.locked_until > new Date()) return { ok: false, error: `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes or ask an admin to reset your password.` };
  if (!checkPassword(password, r.password_hash)) {
    const fails = r.failed_logins + 1;
    await sql`update accounts set failed_logins = ${fails >= MAX_FAILS ? 0 : fails},
      locked_until = ${fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null} where id = ${r.id}`;
    return bad;
  }
  if (!r.active) return { ok: false, error: "This account is disabled. Ask an admin." };
  await sql`update accounts set failed_logins = 0, locked_until = null, last_login_at = now() where id = ${r.id}`;
  return { ok: true, account: toAccount(r) };
}

/** Change own password; returns the new session version (other sessions are signed out). */
export async function changePassword(accountId: string, current: string, next: string): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  const [r] = await sql<{ username: string; password_hash: string }[]>`select username, password_hash from accounts where id = ${accountId} and active`;
  if (!r) return { ok: false, error: "Account not found." };
  if (!checkPassword(current, r.password_hash)) return { ok: false, error: "Current password is wrong." };
  if (current === next) return { ok: false, error: "New password must be different." };
  const problem = passwordProblem(next, r.username);
  if (problem) return { ok: false, error: problem };
  const [u] = await sql<{ session_version: number }[]>`
    update accounts set password_hash = ${hashPassword(next)}, must_change_password = false, session_version = session_version + 1
    where id = ${accountId} returning session_version`;
  forgetAccounts();
  return { ok: true, version: u.session_version };
}

export async function createAccount(input: { username: string; displayName: string; role: Role; password: string; storeIds?: string[]; allStores?: boolean }) {
  const username = input.username.trim();
  if (!validUsername(username)) throw new Error("Username: 3-32 letters, numbers, dots, dashes or underscores.");
  if (!input.displayName.trim()) throw new Error("Enter the person's name.");
  const problem = passwordProblem(input.password, username);
  if (problem) throw new Error(problem);
  const allStores = input.role === "supervisor" && !!input.allStores;
  if (input.role === "supervisor" && !allStores && !input.storeIds?.length) throw new Error("Pick at least one store, or All stores, for a supervisor.");
  await ensureSupervisorAllStores();
  const res = await sql`
    insert into accounts (username, display_name, password_hash, role, must_change_password, all_stores)
    values (${username}, ${input.displayName.trim()}, ${hashPassword(input.password)}, ${input.role}, true, ${allStores})
    on conflict do nothing returning id`;
  if (res.length === 0) throw new Error(`Username "${username}" is already taken.`);
  if (input.role === "supervisor" && !allStores && input.storeIds?.length) {
    const id = (res[0] as unknown as { id: string }).id;
    await sql`insert into account_stores ${sql(input.storeIds.map((store_id) => ({ account_id: id, store_id })))}`;
  }
}

/** Admin sets a temporary password; the user must change it at next sign-in. */
export async function resetPassword(accountId: string, password: string) {
  const [r] = await sql<{ username: string }[]>`select username from accounts where id = ${accountId}`;
  if (!r) throw new Error("Account not found.");
  const problem = passwordProblem(password, r.username);
  if (problem) throw new Error(problem);
  await sql`update accounts set password_hash = ${hashPassword(password)}, must_change_password = true,
    failed_logins = 0, locked_until = null, session_version = session_version + 1 where id = ${accountId}`;
  forgetAccounts();
}

export async function setActive(actor: Account, accountId: string, active: boolean) {
  if (actor.id === accountId && !active) throw new Error("You can't disable your own account.");
  if (!active) {
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from accounts where role = 'admin' and active and id <> ${accountId}`;
    const [t] = await sql<{ role: string }[]>`select role from accounts where id = ${accountId}`;
    if (t?.role === "admin" && n === 0) throw new Error("Keep at least one active admin.");
  }
  await sql`update accounts set active = ${active}, session_version = session_version + ${active ? 0 : 1} where id = ${accountId}`;
  forgetAccounts();
}

export async function setRole(actor: Account, accountId: string, role: Role, storeIds: string[] = [], allStoresPicked = false) {
  if (actor.id === accountId && role !== "admin") throw new Error("You can't remove your own admin role.");
  const allStores = role === "supervisor" && allStoresPicked;
  if (role === "supervisor" && !allStores && storeIds.length === 0) throw new Error("Pick at least one store, or All stores, for a supervisor.");
  await ensureSupervisorAllStores();
  await sql.begin(async (tx) => {
    const [prev] = await tx<{ role: string }[]>`select role from accounts where id = ${accountId}`;
    // Only a role change signs the person out; changing a supervisor's stores applies on their next page load.
    const bump = prev && prev.role !== role && role !== "admin" ? 1 : 0;
    await tx`update accounts set role = ${role}, all_stores = ${allStores}, session_version = session_version + ${bump} where id = ${accountId}`;
    await tx`delete from account_stores where account_id = ${accountId}`;
    if (role === "supervisor" && !allStores && storeIds.length) {
      await tx`insert into account_stores ${tx(storeIds.map((store_id) => ({ account_id: accountId, store_id })))}`;
    }
  });  forgetAccounts();
}

/** Stores this account may schedule: null means all stores. */
export async function scheduleStores(a: Account): Promise<string[] | null> {
  if (a.role !== "supervisor") return null;
  await ensureSupervisorAllStores();
  const [acc] = await sql<{ all_stores: boolean }[]>`select all_stores from accounts where id = ${a.id}`;
  if (acc?.all_stores) return null;
  const rows = await sql<{ store_id: string }[]>`select store_id from account_stores where account_id = ${a.id}`;
  return rows.map((r) => r.store_id);
}
