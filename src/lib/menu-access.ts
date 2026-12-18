// Menu Access (Settings → Accounts): per-account Allow / Deny for each top-menu page.
// Saved in account_permissions with keys "menu:<key>" (same table as Role Access, no migration needed).
// Nothing ticked = the account's role decides: admins and users see every menu, supervisors only Schedule.
import { sql } from "./db";
import type { Account, Role } from "./accounts";
import { ensurePermissions, type Override } from "./permissions";
import { forgetShortCached, shortCached } from "./short-cache";

export const MENUS = [
  { key: "dashboard", label: "Dashboard", href: "/", also: ["/stores"] }, // store pages open from the dashboard cards
  { key: "employees", label: "Employees", href: "/employees", also: [] },
  { key: "schedule", label: "Schedule", href: "/schedule", also: [] },
  { key: "payroll", label: "Payroll", href: "/payroll", also: ["/cash-advances", "/overtime"] }, // allowed = any sub-tab allowed
  { key: "reports", label: "Reports", href: "/reports", also: [] },
  { key: "import", label: "Import", href: "/import", also: [] },
  { key: "devices", label: "Devices", href: "/devices", also: [] },
  { key: "settings", label: "Settings", href: "/settings", also: ["/accounts"] },
] as const;

/** Payroll sub-tabs, each with its own Allow / Deny (same order and hrefs as src/app/payroll/tabs.ts). */
export const PAYROLL_SUBS = [
  { key: "payroll.cutoff", label: "Payroll Cut-off", href: "/payroll", also: [] }, // also every /payroll/<period> page
  { key: "payroll.overtime", label: "Overtime", href: "/payroll/overtime", also: ["/overtime"] },
  { key: "payroll.holiday-pay", label: "Holiday pay", href: "/payroll/holiday-pay", also: [] },
  { key: "payroll.deductions", label: "Deductions", href: "/payroll/deductions", also: [] },
  { key: "payroll.cash-advances", label: "Cash advances", href: "/payroll/cash-advances", also: ["/cash-advances"] },
  { key: "payroll.cashbond", label: "CashBond", href: "/payroll/cashbond", also: [] },
  { key: "payroll.time-record", label: "Time Record", href: "/payroll/time-record", also: [] },
  { key: "payroll.manual-entry", label: "Manual Time Entry", href: "/payroll/manual-entry", also: [] },
] as const;

export type MenuKey = (typeof MENUS)[number]["key"];
export type SubKey = (typeof PAYROLL_SUBS)[number]["key"];
/** Everything that has its own Allow / Deny: the top menus except Payroll, and each Payroll sub-tab. */
export type AccessKey = Exclude<MenuKey, "payroll"> | SubKey;
export const ACCESS_KEYS: AccessKey[] = [
  ...MENUS.filter((m) => m.key !== "payroll").map((m) => m.key as Exclude<MenuKey, "payroll">),
  ...PAYROLL_SUBS.map((p) => p.key),
];
export const isAccessKey = (k: string): k is AccessKey => (ACCESS_KEYS as string[]).includes(k);
const isStoredKey = (k: string) => isAccessKey(k) || k === "payroll"; // "payroll" = saved before sub-tabs existed
const DB_KEY = (k: string) => `menu:${k}`;

export type Allowed = Record<MenuKey | SubKey, boolean>;

/** What the role gives when neither Allow nor Deny is ticked (Payroll sub-tabs follow Payroll). */
export const menuRoleDefault = (role: Role, key: MenuKey | SubKey): boolean => (role === "supervisor" ? key === "schedule" : true);

export const resolveMenu = (role: Role, key: MenuKey | SubKey, override: Override): boolean =>
  override === "allow" ? true : override === "deny" ? false : menuRoleDefault(role, key);

const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

/** Which top menu a URL belongs to (null = not a menu page, e.g. My account or sign out). */
export function menuForPath(path: string): MenuKey | null {
  for (const m of MENUS) {
    if (m.href === "/" ? path === "/" : under(path, m.href)) return m.key;
    if (m.also.some((b) => under(path, b))) return m.key;
  }
  return null;
}

/** The Allow / Deny that covers a URL: the Payroll sub-tab for payroll pages, else the top menu. */
export function accessForPath(path: string): AccessKey | null {
  const menu = menuForPath(path);
  if (menu !== "payroll") return menu;
  const hit = PAYROLL_SUBS.filter((p) => p.key !== "payroll.cutoff")
    .find((p) => [p.href, ...p.also].some((b) => under(path, b)));
  return hit?.key ?? "payroll.cutoff"; // /payroll, period pages and payslips
}

export async function loadMenuOverrides(accountId: string): Promise<Partial<Record<string, Override>>> {
  await ensurePermissions();
  // Middleware, layout and page all ask for the same account's menus on every page view.
  const rows = await shortCached(`menus:${accountId}`, 5_000, () => sql<{ permission: string; allowed: boolean }[]>`
    select permission, allowed from account_permissions where account_id = ${accountId} and permission like 'menu:%'`);
  const out: Partial<Record<string, Override>> = {};
  for (const r of rows) {
    const k = r.permission.slice(5);
    if (isStoredKey(k)) out[k] = r.allowed ? "allow" : "deny";
  }
  return out;
}

/** The tick shown for a row: its own, or for a Payroll sub-tab the old whole-Payroll tick if it has none. */
export const overrideFor = (o: Partial<Record<string, Override>>, key: AccessKey): Override =>
  o[key] ?? (key.startsWith("payroll.") ? o.payroll ?? null : null);

export function allowedFrom(role: Role, o: Partial<Record<string, Override>>): Allowed {
  const out = {} as Allowed;
  for (const k of ACCESS_KEYS) out[k] = resolveMenu(role, k, overrideFor(o, k));
  out.payroll = PAYROLL_SUBS.some((p) => out[p.key]);
  return out;
}

/** Every top menu and Payroll sub-tab, and whether this account may open it. */
export async function menusFor(account: Pick<Account, "id" | "role">): Promise<Allowed> {
  return allowedFrom(account.role, await loadMenuOverrides(account.id));
}

/** Where a top-menu link goes: Payroll opens its first allowed sub-tab. */
export const menuHref = (allowed: Allowed, key: MenuKey): string =>
  key === "payroll" ? PAYROLL_SUBS.find((p) => allowed[p.key])?.href ?? "/payroll" : MENUS.find((m) => m.key === key)!.href;

/** Where to send an account that opened a denied page: the first menu it may open, else My account. */
export const firstAllowedHref = (allowed: Allowed): string => {
  const m = MENUS.find((x) => allowed[x.key]);
  return m ? menuHref(allowed, m.key) : "/account";
};

/** Where a denied page sends the account: another Payroll sub-tab if it has one, else the first allowed menu. */
export const deniedRedirect = (allowed: Allowed, key: AccessKey): string =>
  key.startsWith("payroll.") && allowed.payroll ? menuHref(allowed, "payroll") : firstAllowedHref(allowed);

/**
 * Why this save would lock admins out of Settings (null = fine): you can't deny yourself Settings,
 * and at least one active admin must keep Settings.
 */
export async function settingsLockoutProblem(actorId: string, accountId: string, values: Partial<Record<AccessKey, Override>>): Promise<string | null> {
  if (values.settings !== "deny") return null;
  if (actorId === accountId) return "You can't deny Settings to yourself: you would lose access to Accounts.";
  const others = await sql<{ id: string }[]>`select id from accounts where role = 'admin' and active and id <> ${accountId}`;
  for (const a of others) if ((await menusFor({ id: a.id, role: "admin" })).settings) return null;
  return "At least one active admin must keep Settings.";
}

/** Save the whole Menu Access table for one account (null = neither ticked, the role decides). */
export async function saveMenuOverrides(accountId: string, values: Partial<Record<AccessKey, Override>>, by: string) {
  await ensurePermissions();
  await sql.begin(async (tx) => {
    // The old whole-Payroll tick is replaced by the sub-tab ticks (the form shows it on each sub-tab).
    await tx`delete from account_permissions where account_id = ${accountId} and permission = ${DB_KEY("payroll")}`;
    for (const key of ACCESS_KEYS) {
      const v = values[key] ?? null;
      if (v === null) await tx`delete from account_permissions where account_id = ${accountId} and permission = ${DB_KEY(key)}`;
      else await tx`
        insert into account_permissions (account_id, permission, allowed, updated_at, updated_by)
        values (${accountId}, ${DB_KEY(key)}, ${v === "allow"}, now(), ${by})
        on conflict (account_id, permission) do update set allowed = excluded.allowed, updated_at = now(), updated_by = excluded.updated_by`;
    }
  });  forgetShortCached("menus:");
}

/**
 * Where to go after sign-in. A server-action redirect renders the target page without passing the
 * middleware, so a denied menu is swapped for the first allowed one here.
 */
export async function landingFor(account: Pick<Account, "id" | "role">, path: string): Promise<string> {
  const key = accessForPath(path.split(/[?#]/)[0]);
  if (!key) return path;
  const allowed = await menusFor(account);
  return allowed[key] ? path : deniedRedirect(allowed, key);
}
