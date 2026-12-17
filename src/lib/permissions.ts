// Role Access (Settings → Accounts): per-account Allow / Deny for single actions.
// To add a permission, add one line to PERMISSIONS and check it with can(account, "<key>") in the server action.
import { sql } from "./db";
import type { Account, Role } from "./accounts";
import { forgetShortCached } from "./short-cache";

export const PERMISSIONS = [
  { key: "ca.delete", label: "Delete CA", hint: "Delete a cash advance on Payroll → Cash advances.", defaultRoles: ["admin"] },
  { key: "overtime.decide", label: "Approve/Reject Overtime", hint: "Approve or reject on Payroll → Overtime.", defaultRoles: ["admin", "user"] },
  { key: "ca.decide", label: "Approve/Reject CA", hint: "Approve or reject new cash advances. Without it, a cash advance this account adds waits for approval.", defaultRoles: ["admin", "user"] },
  { key: "holiday.decide", label: "Approve/Reject Holiday Pay", hint: "Approve, reject or undo on Payroll → Holiday pay.", defaultRoles: ["admin", "user"] },
  { key: "deductions.edit", label: "Edit/Delete Deductions", hint: "Edit, stop repeating or delete on Payroll → Deductions (adding is not affected).", defaultRoles: ["admin", "user"] },
  { key: "deductions.cutoff", label: "Change Deduction Cutoff", hint: "Add a deduction to a cutoff other than the current one. Without it, new deductions go on the current cutoff only.", defaultRoles: ["admin", "user"] },
  { key: "employees.edit", label: "Edit Employees Details", hint: "Change a saved employee's profile, or set employment status on the Employees list. Without it, profiles are read-only (adding new employees still works).", defaultRoles: ["admin", "user"] },
  { key: "employees.customRate", label: "Custom Rate Type", hint: "Use \"Custom daily/hourly rate\" on an employee's Rate type. Without it, only rates from Settings → Rates can be picked.", defaultRoles: ["admin", "user"] },
  { key: "cashbond.return", label: "Return Cashbond", hint: "Record or undo a CashBond return on Payroll → CashBond.", defaultRoles: ["admin", "user"] },
  { key: "manualEntry.delete", label: "Delete Manual Time Entry", hint: "Delete a staff-added time entry on Payroll → Manual Time Entry.", defaultRoles: ["admin"] },
  { key: "timeRecord.correct", label: "Correct Time Record Punches", hint: "Mark a punch as time in or time out, or move it to the day before or after, on Payroll → Time Record.", defaultRoles: ["admin", "user"] },
  { key: "timeRecord.delete", label: "Delete Time Record Punches", hint: "Delete an erroneous punch (or restore a deleted one) on Payroll → Time Record. Deleted punches are left out of payroll.", defaultRoles: ["admin"] },
  { key: "payroll.reopen", label: "Reopen Payroll for changes", hint: "Reopen a finalized payroll on Payroll Cut-off.", defaultRoles: ["admin"] },
] as const satisfies readonly { key: string; label: string; hint: string; defaultRoles: readonly Role[] }[];

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];
export type Override = "allow" | "deny" | null;

export const isPermissionKey = (k: string): k is PermissionKey => PERMISSIONS.some((p) => p.key === k);

/** What the account's role gives when neither Allow nor Deny is ticked. */
export const roleDefault = (role: Role, key: PermissionKey): boolean =>
  (PERMISSIONS.find((p) => p.key === key)!.defaultRoles as readonly Role[]).includes(role);

/** Allow or Deny wins; nothing ticked falls back to the role. */
export const resolvePermission = (role: Role, key: PermissionKey, override: Override): boolean =>
  override === "allow" ? true : override === "deny" ? false : roleDefault(role, key);

const CREATE = `
create table if not exists account_permissions (
  account_id uuid not null references accounts(id) on delete cascade,
  permission text not null,
  allowed boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id) on delete set null,
  primary key (account_id, permission)
)`; // same as supabase/migrations/0021_role_access.sql

const g = globalThis as unknown as { __permSetup?: Promise<unknown> };
export function ensurePermissions(): Promise<unknown> {
  g.__permSetup ??= (async () => {
    await sql.unsafe(CREATE);
    await sql.unsafe("alter table account_permissions enable row level security");
  })().catch((e) => {
    g.__permSetup = undefined;
    throw e;
  });
  return g.__permSetup;
}

/** Ticked Allow / Deny per permission for one account. */
export async function loadOverrides(accountId: string): Promise<Partial<Record<PermissionKey, Override>>> {
  await ensurePermissions();
  const rows = await sql<{ permission: string; allowed: boolean }[]>`
    select permission, allowed from account_permissions where account_id = ${accountId}`;
  const out: Partial<Record<PermissionKey, Override>> = {};
  for (const r of rows) if (isPermissionKey(r.permission)) out[r.permission] = r.allowed ? "allow" : "deny";
  return out;
}

/** Whether this account may do it. Always check on the server, not just by hiding the button. */
export async function can(account: Account | null, key: PermissionKey): Promise<boolean> {
  if (!account) return false;
  const o = await loadOverrides(account.id);
  return resolvePermission(account.role, key, o[key] ?? null);
}

/** Several at once, for a page that shows or hides buttons. */
export async function permissionsFor(account: Account | null): Promise<Record<PermissionKey, boolean>> {
  const o = account ? await loadOverrides(account.id) : {};
  return Object.fromEntries(PERMISSIONS.map((p) => [p.key, account ? resolvePermission(account.role, p.key, o[p.key] ?? null) : false])) as Record<PermissionKey, boolean>;
}

/** Save the whole table for one account (null = neither ticked, the role decides). */
export async function saveOverrides(accountId: string, values: Partial<Record<PermissionKey, Override>>, by: string) {
  await ensurePermissions();
  await sql.begin(async (tx) => {
    for (const p of PERMISSIONS) {
      const v = values[p.key] ?? null;
      if (v === null) await tx`delete from account_permissions where account_id = ${accountId} and permission = ${p.key}`;
      else await tx`
        insert into account_permissions (account_id, permission, allowed, updated_at, updated_by)
        values (${accountId}, ${p.key}, ${v === "allow"}, now(), ${by})
        on conflict (account_id, permission) do update set allowed = excluded.allowed, updated_at = now(), updated_by = excluded.updated_by`;
    }
  });  forgetShortCached("menus:");
}
