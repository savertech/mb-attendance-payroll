import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { createAccount, currentAccount, MIN_PASSWORD, parseRole, resetPassword, setActive, setRole } from "@/lib/accounts";
import { fmtTime } from "../../format";
import { isPermissionKey, loadOverrides, PERMISSIONS, roleDefault, saveOverrides, type Override, type PermissionKey } from "@/lib/permissions";
import { isAccessKey, loadMenuOverrides, MENUS, menuRoleDefault, overrideFor, PAYROLL_SUBS, saveMenuOverrides, settingsLockoutProblem, type AccessKey } from "@/lib/menu-access";
import { AccessTable, AccountPicker } from "./role-access";
import { StorePicker } from "./store-picker";
import { ensureSupervisorAllStores } from "@/lib/supervisor-stores";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const me = await currentAccount();
  if (!me) redirect("/login");
  if (me.role !== "admin") redirect("/");
  return me;
}

const back = (msg: string, isError = false, access?: string, anchor = "role-access"): never =>
  redirect(`/settings/accounts?${isError ? "error" : "msg"}=${encodeURIComponent(msg)}${access ? `&access=${access}#${anchor}` : ""}`);
const ROLE_NAMES: Record<string, string> = { admin: "Admin", user: "User", supervisor: "Scheduling supervisor" };

async function run(fn: () => Promise<unknown>, ok: string) {
  try {
    await fn();
  } catch (e) {
    back(e instanceof Error ? e.message : "Something went wrong.", true);
  }
  back(ok);
}

async function create(formData: FormData) {
  "use server";
  await requireAdmin();
  const username = String(formData.get("username") ?? "");
  await run(() => createAccount({
    username,
    displayName: String(formData.get("display_name") ?? ""),
    role: parseRole(formData.get("role")),
    password: String(formData.get("password") ?? ""),
    storeIds: formData.getAll("store_ids").map(String),
    allStores: formData.get("all_stores") === "1",
  }), `Account ${username} created. They will choose their own password at first sign-in.`);
}

async function reset(formData: FormData) {
  "use server";
  await requireAdmin();
  await run(() => resetPassword(String(formData.get("id")), String(formData.get("password") ?? "")), "Temporary password set. They must change it at next sign-in.");
}

async function toggle(formData: FormData) {
  "use server";
  const me = await requireAdmin();
  const active = formData.get("active") === "1";
  await run(() => setActive(me, String(formData.get("id")), active), active ? "Account enabled." : "Account disabled and signed out.");
}

async function role(formData: FormData) {
  "use server";
  const me = await requireAdmin();
  await run(() => setRole(me, String(formData.get("id")), parseRole(formData.get("role")), formData.getAll("store_ids").map(String), formData.get("all_stores") === "1"), "Role and stores saved.");
}

async function saveAccess(formData: FormData) {
  "use server";
  const me = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const [a] = /^[0-9a-f-]{36}$/i.test(id) ? await sql<{ username: string }[]>`select username from accounts where id = ${id}` : [];
  if (!a) back("Role Access not saved: account not found.", true);
  const values: Partial<Record<PermissionKey, Override>> = {};
  for (const [k, v] of formData.entries()) {
    const key = k.startsWith("perm:") ? k.slice(5) : "";
    if (isPermissionKey(key)) values[key] = v === "allow" || v === "deny" ? v : null;
  }
  try {
    await saveOverrides(id, values, me.id);
  } catch (e) {
    back(e instanceof Error ? e.message : "Role Access not saved.", true, id);
  }
  back(`Role Access saved for ${a.username}.`, false, id);
}

async function saveMenus(formData: FormData) {
  "use server";
  const me = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const [a] = /^[0-9a-f-]{36}$/i.test(id) ? await sql<{ username: string }[]>`select username from accounts where id = ${id}` : [];
  if (!a) back("Menu Access not saved: account not found.", true);
  const values: Partial<Record<AccessKey, Override>> = {};
  for (const [k, v] of formData.entries()) {
    const key = k.startsWith("menu:") ? k.slice(5) : "";
    if (isAccessKey(key)) values[key] = v === "allow" || v === "deny" ? v : null;
  }
  let problem: string | null = null;
  try {
    problem = await settingsLockoutProblem(me.id, id, values);
    if (!problem) await saveMenuOverrides(id, values, me.id);
  } catch (e) {
    problem = e instanceof Error ? e.message : "Menu Access not saved.";
  }
  if (problem) back(`Menu Access not saved: ${problem}`, true, id, "menu-access");
  back(`Menu Access saved for ${a.username}. It applies on their next page load.`, false, id, "menu-access");
}

export default async function Accounts({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string; access?: string }> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  await ensureSupervisorAllStores();
  const stores = await sql<{ id: string; name: string }[]>`select id::text, name from stores where active order by name`;
  const assigned = await sql<{ account_id: string; store_id: string }[]>`
    select a.account_id::text, a.store_id::text from account_stores a join stores s on s.id = a.store_id and s.active`;
  const storesOf = (id: string) => assigned.filter((a) => a.account_id === id).map((a) => a.store_id);
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const roleOptions = <><option value="user">User</option><option value="supervisor">Scheduling supervisor</option><option value="admin">Admin</option></>;
  const rows = await sql<{ id: string; username: string; display_name: string; role: string; all_stores: boolean; active: boolean; must_change_password: boolean; last_login_at: Date | null; locked_until: Date | null }[]>`
    select id::text, username, display_name, role, all_stores, active, must_change_password, last_login_at, locked_until
    from accounts order by active desc, lower(username)`;
  const accessAccount = rows.find((r) => r.id === sp.access) ?? rows.find((r) => r.active && r.id !== me.id) ?? rows[0];
  const overrides = accessAccount ? await loadOverrides(accessAccount.id) : {};
  const menuOverrides = accessAccount ? await loadMenuOverrides(accessAccount.id) : {};
  const accessRole = parseRole(accessAccount?.role);
  const pickerAccounts = rows.map((r) => ({ id: r.id, label: `${r.display_name} (${r.username}) · ${ROLE_NAMES[r.role] ?? r.role}${r.active ? "" : " · disabled"}` }));
  return (
    <>
      <p className="muted">Admins manage accounts. Users can do everything else. Scheduling supervisors can only work on the stores ticked for them: one, several, or All stores.</p>
      {sp.msg && <p className="notice success">{sp.msg}</p>}
      {sp.error && <p className="notice error">{sp.error}</p>}
      <form action={create} className="card stack">
        <h2>Create account</h2>
        <div className="toolbar">
          <label>Name<input name="display_name" required placeholder="e.g. Maria Santos" /></label>
          <label>Username<input name="username" required pattern="[a-zA-Z0-9._\-]{3,32}" autoCapitalize="none" placeholder="e.g. maria" /></label>
          <label>Temporary password<input name="password" type="text" required minLength={MIN_PASSWORD} autoComplete="off" /></label>
          <label>Role<select name="role" defaultValue="user">{roleOptions}</select></label>
          <div className="supervisor-only"><span className="field-label">Stores</span><StorePicker key={sp.msg ?? sp.error ?? "new"} stores={stores} selected={[]} allStores={false} label="Stores for a new supervisor" /></div>
          <button type="submit">Create account</button>
        </div>
        <p className="muted">For a Scheduling supervisor, tick their stores, or All stores to include every store (also stores you add later). Give the person their username and temporary password. They&apos;ll be asked to set their own password when they first sign in.</p>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Stores</th><th>Status</th><th>Last sign-in</th><th>Reset password</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td>{r.display_name}{r.id === me.id && <span className="muted"> (you)</span>}</td>
                <td>{r.username}</td>
                <td>
                  <form action={role} className="inline" id={`role-${r.id}`}>
                    <input type="hidden" name="id" value={r.id} />
                    <select name="role" defaultValue={r.role} aria-label={`Role for ${r.username}`}>{roleOptions}</select>
                    <button type="submit" className="secondary">Save</button>
                  </form>
                </td>
                <td className="stores-cell">
                  {r.role !== "supervisor" ? <span className="muted not-supervisor">All (not limited)</span>
                    : r.all_stores ? <span className="chip p-approved">All stores</span>
                    : storesOf(r.id).length === 0 ? <span className="chip p-draft">No stores yet</span>
                    : <span className="store-chips">{storesOf(r.id).map((id) => storeName.get(id) ?? "").sort((a, b) => a.localeCompare(b)).map((n) => <span key={n} className="chip">{n}</span>)}</span>}
                  <div className="supervisor-only">
                    <StorePicker key={`${r.role}-${r.all_stores}-${storesOf(r.id).join(",")}`} form={`role-${r.id}`} stores={stores} selected={storesOf(r.id)} allStores={r.all_stores} label={`Stores for ${r.username}`} idleText={r.role === "supervisor" ? "Change stores" : "Pick stores"} />
                  </div>
                </td>
                <td>
                  {!r.active ? <span className="chip p-cancelled">Disabled</span>
                    : r.locked_until && new Date(r.locked_until) > new Date() ? <span className="chip p-rejected">Locked</span>
                    : r.must_change_password ? <span className="chip p-draft">Must set password</span>
                    : <span className="chip p-approved">Active</span>}
                </td>
                <td>{r.last_login_at ? `${new Date(r.last_login_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} ${fmtTime(new Date(r.last_login_at))}` : "Never"}</td>
                <td>
                  <form action={reset} className="inline">
                    <input type="hidden" name="id" value={r.id} />
                    <input name="password" type="text" minLength={MIN_PASSWORD} required placeholder="Temporary password" className="small" autoComplete="off" aria-label={`Temporary password for ${r.username}`} />
                    <button type="submit" className="secondary">Reset</button>
                  </form>
                </td>
                <td>
                  {r.id !== me.id && (
                    <form action={toggle}>
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.active ? "0" : "1"} />
                      <button type="submit" className="secondary">{r.active ? "Disable" : "Enable"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {accessAccount && (
        <section className="card stack" id="role-access">
          <h2>Role Access</h2>
          <p className="muted">Allow or Deny a permission for one account. Tick neither to keep what the account&apos;s role gives. Deny also applies to admins.</p>
          <div className="toolbar">
            <AccountPicker selected={accessAccount.id} accounts={pickerAccounts} />
          </div>
          <form action={saveAccess} className="stack" key={accessAccount.id}>
            <input type="hidden" name="id" value={accessAccount.id} />
            <AccessTable
              roleName={ROLE_NAMES[accessRole]}
              rows={PERMISSIONS.map((p) => ({ key: p.key, label: p.label, hint: p.hint, value: overrides[p.key] ?? null, roleDefault: roleDefault(accessRole, p.key) }))}
            />
            <div><button type="submit">Save Role Access</button></div>
          </form>
        </section>
      )}
      {accessAccount && (
        <section className="card stack" id="menu-access">
          <h2>Menu Access</h2>
          <p className="muted">Allow or Deny a top menu for one account. A denied menu is hidden from their top bar and its pages are blocked, even if they type the address. Tick neither to keep what the account&apos;s role gives. You can&apos;t deny Settings to yourself, and at least one admin must keep Settings.</p>
          <div className="toolbar">
            <AccountPicker selected={accessAccount.id} accounts={pickerAccounts} anchor="menu-access" />
          </div>
          <form action={saveMenus} className="stack" key={accessAccount.id}>
            <input type="hidden" name="id" value={accessAccount.id} />
            <AccessTable
              first="Menu"
              prefix="menu"
              roleName={ROLE_NAMES[accessRole]}
              rows={MENUS.map((m) => m.key === "payroll"
                ? { group: m.key, label: m.label, hint: "Allow or Deny each Payroll sub-tab. Payroll shows in the top bar while at least one is allowed.", children: PAYROLL_SUBS.map((p) => ({ key: p.key, label: p.label, hint: "", value: overrideFor(menuOverrides, p.key), roleDefault: menuRoleDefault(accessRole, p.key) })) }
                : { key: m.key, label: m.label, hint: "", value: overrideFor(menuOverrides, m.key), roleDefault: menuRoleDefault(accessRole, m.key) })}
            />
            <div><button type="submit">Save Menu Access</button></div>
          </form>
        </section>
      )}
    </>
  );
}
