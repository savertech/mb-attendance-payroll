// Menu Access (Settings → Accounts): per-account Allow / Deny for each top-menu page.
// Saved in account_permissions with keys "menu:<key>" (same table as Role Access, no migration needed).
// Nothing ticked = the account's role decides: admins and users see every menu, supervisors only Schedule.
import { sql } from "./db";
import type { Account, Role } from "./accounts";
import { ensurePermissions, type Override } from "./permissions";

export const MENUS = [
  { key: "dashboard", label: "Dashboard", href: "/", also: ["/stores"] }, // store pages open from the dashboard cards
  { key: "employees", label: "Employees", href: "/employees", also: [] },
  { key: "schedule", label: "Schedule", href: "/schedule", also: [] },
  { key: "payroll", label: "Payroll", href: "/payroll", also: ["/cash-advances", "/overtime"] },
  { key: "reports", label: "Reports", href: "/reports", also: [] },
  { key: "import", label: "Import", href: "/import", also: [] },
  { key: "devices", label: "Devices", href: "/devices", also: [] },
  { key: "settings", label: "Settings", href: "/settings", also: ["/accounts"] },
] as const;

export type MenuKey = (typeof MENUS)[number]["key"];
export const isMenuKey = (k: string): k is MenuKey => MENUS.some((m) => m.key === k);
const DB_KEY = (k: MenuKey) => `menu:${k}`;

/** What the role gives when neither Allow nor Deny is ticked. */
export const menuRoleDefault = (role: Role, key: MenuKey): boolean => (role === "supervisor" ? key === "schedule" : true);

export const resolveMenu = (role: Role, key: MenuKey, override: Override): boolean =>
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

export async function loadMenuOverrides(accountId: string): Promise<Partial<Record<MenuKey, Override>>> {
  await ensurePermissions();
  const rows = await sql<{ permission: string; allowed: boolean }[]>`
    select permission, allowed from account_permissions where account_id = ${accountId} and permission like 'menu:%'`;
  const out: Partial<Record<MenuKey, Override>> = {};
  for (const r of rows) {
    const k = r.permission.slice(5);
    if (isMenuKey(k)) out[k] = r.allowed ? "allow" : "deny";
  }
  return out;
}

export const allowedFrom = (role: Role, o: Partial<Record<MenuKey, Override>>): Record<MenuKey, boolean> =>
  Object.fromEntries(MENUS.map((m) => [m.key, resolveMenu(role, m.key, o[m.key] ?? null)])) as Record<MenuKey, boolean>;

/** Every top menu and whether this account may open it. */
export async function menusFor(account: Pick<Account, "id" | "role">): Promise<Record<MenuKey, boolean>> {
  return allowedFrom(account.role, await loadMenuOverrides(account.id));
}

/** Where to send an account that opened a denied page: the first menu it may open, else My account. */
export const firstAllowedHref = (allowed: Record<MenuKey, boolean>): string => MENUS.find((m) => allowed[m.key])?.href ?? "/account";

/**
 * Why this save would lock admins out of Settings (null = fine): you can't deny yourself Settings,
 * and at least one active admin must keep Settings.
 */
export async function settingsLockoutProblem(actorId: string, accountId: string, values: Partial<Record<MenuKey, Override>>): Promise<string | null> {
  if (values.settings !== "deny") return null;
  if (actorId === accountId) return "You can't deny Settings to yourself: you would lose access to Accounts.";
  const others = await sql<{ id: string }[]>`select id from accounts where role = 'admin' and active and id <> ${accountId}`;
  for (const a of others) if ((await menusFor({ id: a.id, role: "admin" })).settings) return null;
  return "At least one active admin must keep Settings.";
}

/** Save the whole Menu Access table for one account (null = neither ticked, the role decides). */
export async function saveMenuOverrides(accountId: string, values: Partial<Record<MenuKey, Override>>, by: string) {
  await ensurePermissions();
  await sql.begin(async (tx) => {
    for (const m of MENUS) {
      const v = values[m.key] ?? null;
      if (v === null) await tx`delete from account_permissions where account_id = ${accountId} and permission = ${DB_KEY(m.key)}`;
      else await tx`
        insert into account_permissions (account_id, permission, allowed, updated_at, updated_by)
        values (${accountId}, ${DB_KEY(m.key)}, ${v === "allow"}, now(), ${by})
        on conflict (account_id, permission) do update set allowed = excluded.allowed, updated_at = now(), updated_by = excluded.updated_by`;
    }
  });
}

/**
 * Where to go after sign-in. A server-action redirect renders the target page without passing the
 * middleware, so a denied menu is swapped for the first allowed one here.
 */
export async function landingFor(account: Pick<Account, "id" | "role">, path: string): Promise<string> {
  const menu = menuForPath(path.split(/[?#]/)[0]);
  if (!menu) return path;
  const allowed = await menusFor(account);
  return allowed[menu] ? path : firstAllowedHref(allowed);
}
