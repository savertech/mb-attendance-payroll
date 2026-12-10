import Link from "next/link";
import { isSecureRequest } from "@/lib/cookie-secure";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { adminPunch, createKiosk, KIOSK_COOKIE } from "@/lib/manual-punch";
import { currentAccount, scheduleStores } from "@/lib/accounts";
import { fmtTime } from "../../format";
import { looksLikeProblem } from "@/lib/notice";

export const dynamic = "force-dynamic";

const PAGE = "/payroll/manual-entry";
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

/** Stores the signed-in account may use here (supervisors: their assigned stores). */
async function reachableStores() {
  const u = await currentAccount();
  if (!u) redirect("/login");
  const allowed = await scheduleStores(u);
  const stores = await sql<{ id: string; name: string }[]>`select id::text, name from stores where active order by name`;
  return { user: u, stores: allowed ? stores.filter((s) => allowed.includes(s.id)) : stores };
}

const back = (store: string, msg: string) => `${PAGE}?${new URLSearchParams({ ...(store ? { store } : {}), msg })}`;

async function addPunch(formData: FormData) {
  "use server";
  const { user, stores } = await reachableStores();
  const view = String(formData.get("view") ?? "");
  const employeeId = String(formData.get("employee_id") ?? "");
  const at = new Date(`${String(formData.get("at"))}:00+08:00`);
  const reason = String(formData.get("reason") ?? "").trim();
  if (!isId(employeeId)) redirect(back(view, "Choose an employee"));
  if (isNaN(at.getTime()) || !reason) redirect(back(view, "Enter a time and a reason"));
  if (at.getTime() > Date.now() + 5 * 60_000) redirect(back(view, "Time cannot be in the future"));
  const [emp] = await sql<{ store_id: string | null }[]>`select store_id::text from employees where id = ${employeeId}`;
  if (!emp || !stores.some((s) => s.id === emp.store_id)) redirect(back(view, "You cannot add time for this employee"));
  await adminPunch(employeeId, at, reason, user.username);
  revalidatePath(`/stores/${emp.store_id}`);
  redirect(back(view, "Time entry saved"));
}

async function setupKiosk(formData: FormData) {
  "use server";
  const { stores } = await reachableStores();
  const storeId = String(formData.get("store_id") ?? "");
  if (!stores.some((s) => s.id === storeId)) redirect(back(String(formData.get("view") ?? ""), "Choose a store for the time clock"));
  const value = await createKiosk(storeId);
  (await cookies()).set(KIOSK_COOKIE, value, {
    httpOnly: true, sameSite: "lax", secure: await isSecureRequest(), maxAge: 400 * 24 * 3600, path: "/",
  });
  redirect("/kiosk");
}

/** Payroll → Manual Time Entry: store time clock set-up, staff time entries, and recent kiosk/manual punches. */
export default async function ManualTimeEntry({ searchParams }: { searchParams: Promise<{ store?: string; msg?: string }> }) {
  const { store: storeParam = "", msg } = await searchParams;
  const { stores } = await reachableStores();
  const store = stores.some((s) => s.id === storeParam) ? storeParam : "";
  const storeIds = store ? [store] : stores.map((s) => s.id);
  const storeName = new Map(stores.map((s) => [s.id, s.name]));

  const emps = storeIds.length === 0 ? [] : await sql<{ id: string; employee_no: string; name: string; store_id: string }[]>`
    select id, employee_no, first_name || ' ' || last_name as name, store_id::text
    from employees where store_id in ${sql(storeIds)} and active order by last_name, first_name`;
  const recent = storeIds.length === 0 ? [] : await sql<{ name: string; employee_no: string; store_id: string; punched_at: Date; source: string; note: string | null }[]>`
    select e.first_name || ' ' || e.last_name as name, e.employee_no, e.store_id::text, p.punched_at, p.source, p.note
    from punches p join employees e on e.id = p.employee_id
    where e.store_id in ${sql(storeIds)} and p.source in ('kiosk','manual') and p.punched_at > now() - interval '3 days'
    order by p.punched_at desc limit 100`;
  const nowLocal = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16);

  // Employee choices grouped by store when showing all stores.
  const groups = stores.map((s) => ({ ...s, emps: emps.filter((e) => e.store_id === s.id) })).filter((g) => g.emps.length > 0);

  return (
    <>
      {msg && <p className={`notice ${looksLikeProblem(msg) ? "error" : "success"}`}>{msg}</p>}
      <form className="toolbar" key={store}>
        <label>Store
          <select name="store" defaultValue={store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <button type="submit">Show</button>
      </form>

      <section className="card stack">
        <h2>Store time clock</h2>
        <p className="muted">Open this page on the store&apos;s phone or tablet, choose the store and press the button. That device becomes the time clock: staff enter their employee ID and PIN to clock in and out. Then sign out of the admin account on it.</p>
        <form action={setupKiosk} className="toolbar" key={`k${store}`}>
          <input type="hidden" name="view" value={store} />
          <label>Store
            <select name="store_id" defaultValue={store} required>
              <option value="" disabled>Choose a store</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <button type="submit">Use this device as the store time clock</button>
        </form>
      </section>

      <section className="card stack">
        <h2>Add a time entry</h2>
        <p className="muted">For a forgotten clock-in or clock-out. Each entry records who added it and why.</p>
        <form action={addPunch} className="toolbar">
          <input type="hidden" name="view" value={store} />
          <label>Employee
            <select name="employee_id" required>
              {store
                ? emps.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.employee_no})</option>)
                : groups.map((g) => (
                  <optgroup key={g.id} label={g.name}>
                    {g.emps.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.employee_no})</option>)}
                  </optgroup>
                ))}
            </select>
          </label>
          <label>Date and time<input type="datetime-local" name="at" defaultValue={nowLocal} required /></label>
          <label>Reason<input name="reason" placeholder="e.g. Forgot to clock out" required /></label>
          <button type="submit">Save entry</button>
        </form>
      </section>

      <p className="muted">Employee PINs and device IDs are under <Link className="link" href={`/employees/pins${store ? `?store=${store}` : ""}`}>Employees → Pins and Device IDs</Link>.</p>

      <h2>Recent kiosk and manual entries</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Employee</th><th>Store</th><th>Time</th><th>Source</th><th>Note</th></tr></thead>
          <tbody>
            {recent.length === 0 && <tr><td colSpan={5} className="muted">None in the last 3 days.</td></tr>}
            {recent.map((r, i) => (
              <tr key={i}>
                <td>{r.name} <span className="muted">{r.employee_no}</span></td>
                <td>{storeName.get(r.store_id) ?? "—"}</td>
                <td>{new Date(r.punched_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} {fmtTime(new Date(r.punched_at))}</td>
                <td>{r.source === "kiosk" ? "Time clock" : "Admin entry"}</td>
                <td>{r.note ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
