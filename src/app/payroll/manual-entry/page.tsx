import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { adminPunch } from "@/lib/manual-punch";
import { DIRECTION_LABEL, ensurePunchDirection, isPunchDirection } from "@/lib/punch-direction";
import { currentAccount, scheduleStores } from "@/lib/accounts";
import { fmtTime } from "../../format";
import { looksLikeProblem } from "@/lib/notice";
import { can } from "@/lib/permissions";
import { DeleteEntry } from "./delete-button";
import { FilterForm } from "../../filter-form";
import { manilaDate } from "@/lib/attendance";
import { loadCutoffRules, loadPayrollCutoffs } from "@/lib/cutoff-settings";
import { cutoffLabel, cutoffOptions, currentCutoff, withPayrolls } from "@/lib/deductions";
import { entryWindow } from "@/lib/entry-filter";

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

/** Back to the page with a message. `view` is the store id, or the page's query string (store + list filters). */
const back = (view: string, msg: string) => {
  const p = new URLSearchParams(view.includes("=") ? view : view ? { store: view } : {});
  p.delete("msg");
  p.set("msg", msg);
  return `${PAGE}?${p}`;
};
const LIMIT_RECENT = 100;
const LIMIT_FILTERED = 1000;

async function addPunch(formData: FormData) {
  "use server";
  const { user, stores } = await reachableStores();
  const view = String(formData.get("view") ?? "");
  const employeeId = String(formData.get("employee_id") ?? "");
  const at = new Date(`${String(formData.get("at"))}:00+08:00`);
  const reason = String(formData.get("reason") ?? "").trim();
  const direction = String(formData.get("direction") ?? "");
  if (!isId(employeeId)) redirect(back(view, "Choose an employee"));
  if (!isPunchDirection(direction)) redirect(back(view, "Choose whether the entry is a time in or a time out"));
  if (isNaN(at.getTime()) || !reason) redirect(back(view, "Enter a time and a reason"));
  if (at.getTime() > Date.now() + 5 * 60_000) redirect(back(view, "Time cannot be in the future"));
  const [emp] = await sql<{ store_id: string | null }[]>`select store_id::text from employees where id = ${employeeId}`;
  if (!emp || !stores.some((s) => s.id === emp.store_id)) redirect(back(view, "You cannot add time for this employee"));
  await adminPunch(employeeId, at, reason, user.username, direction);
  revalidatePath(`/stores/${emp.store_id}`);
  revalidatePath(PAGE); // a second save redirects to the same address; refresh the recent entries list

  redirect(back(view, "Time entry saved"));
}

/**
 * Delete a staff-added time entry (source manual only; device and time clock punches stay). Refused when the entry's
 * day is in a finalized payroll, because the payslip already shows it: reopen that payroll first.
 */
async function deleteEntry(formData: FormData) {
  "use server";
  const { user, stores } = await reachableStores();
  const view = String(formData.get("view") ?? "");
  const id = String(formData.get("id") ?? "");
  if (!(await can(user, "manualEntry.delete"))) redirect(back(view, "Not deleted: your account is not allowed to delete time entries."));
  if (!/^\d+$/.test(id)) redirect(back(view, "Not deleted: entry not found."));
  const [p] = await sql<{ name: string; store_id: string; punched_at: Date; finalized: string | null }[]>`
    select e.first_name || ' ' || e.last_name as name, e.store_id::text, p.punched_at,
      (select to_char(pp.period_start, 'Mon FMDD') || '–' || to_char(pp.period_end, 'Mon FMDD, YYYY')
         from payroll_periods pp
         where pp.status <> 'draft'
           and (p.punched_at at time zone 'Asia/Manila')::date between pp.period_start and pp.period_end + 1
         limit 1) as finalized
    from punches p join employees e on e.id = p.employee_id
    where p.id = ${id} and p.source = 'manual'`;
  if (!p) redirect(back(view, "Not deleted: entry not found."));
  if (!stores.some((s) => s.id === p.store_id)) redirect(back(view, "Not deleted: you cannot change time for this employee."));
  if (p.finalized) redirect(back(view, `Not deleted: this day is in a finalized payroll (${p.finalized}). Reopen that payroll first.`));
  await sql`delete from punches where id = ${id} and source = 'manual'`;
  revalidatePath(`/stores/${p.store_id}`);
  revalidatePath(PAGE);
  const when = `${new Date(p.punched_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} ${fmtTime(new Date(p.punched_at))}`;
  redirect(back(view, `Deleted ${p.name}'s ${when} time entry. Recompute any draft payroll that includes it.`));
}

/** Payroll → Manual Time Entry: staff time entries and recent kiosk/manual punches. */
export default async function ManualTimeEntry({ searchParams }: { searchParams: Promise<{ store?: string; msg?: string; show?: string; cutoff?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const { store: storeParam = "", msg } = sp;
  const { user, stores } = await reachableStores();
  const mayDelete = await can(user, "manualEntry.delete");
  const store = stores.some((s) => s.id === storeParam) ? storeParam : "";
  const storeIds = store ? [store] : stores.map((s) => s.id);
  const storeName = new Map(stores.map((s) => [s.id, s.name]));

  const emps = storeIds.length === 0 ? [] : await sql<{ id: string; employee_no: string; name: string; store_id: string }[]>`
    select id, employee_no, first_name || ' ' || last_name as name, store_id::text
    from employees where store_id in ${sql(storeIds)} and active order by last_name, first_name`;
  await ensurePunchDirection();

  // List filters: Manual entries only, and a day / date range / payroll cut-off (replaces the default last 3 days).
  const manualOnly = sp.show === "manual";
  const today = manilaDate(new Date());
  const [rules, opened] = await Promise.all([loadCutoffRules(), loadPayrollCutoffs()]);
  const win = entryWindow(sp, rules, opened);
  const current = currentCutoff(today, rules, opened);
  const cutoffs = withPayrolls(cutoffOptions(today, 12, 0, rules), opened).filter((o) => o.start <= today);
  if (win?.cutoff && !cutoffs.some((o) => o.start === win.cutoff)) cutoffs.push({ start: win.start, end: win.end, payDate: win.end, cutoff: 1 });
  cutoffs.sort((a, b) => b.start.localeCompare(a.start));
  const limit = win ? LIMIT_FILTERED : LIMIT_RECENT;
  const sources = manualOnly ? ["manual"] : ["kiosk", "manual"];
  const recent = storeIds.length === 0 ? [] : await sql<{ id: string; name: string; employee_no: string; store_id: string; punched_at: Date; source: string; note: string | null; direction: string | null }[]>`
    select p.id::text, e.first_name || ' ' || e.last_name as name, e.employee_no, e.store_id::text, p.punched_at, p.source, p.note, p.direction
    from punches p join employees e on e.id = p.employee_id
    where e.store_id in ${sql(storeIds)} and p.source in ${sql(sources)}
      and ${win
        ? sql`(p.punched_at at time zone 'Asia/Manila')::date between ${win.start}::date and ${win.end}::date`
        : sql`p.punched_at > now() - interval '3 days'`}
    order by p.punched_at desc limit ${limit}`;
  const filterQs = new URLSearchParams({
    ...(store ? { store } : {}), ...(manualOnly ? { show: "manual" } : {}),
    ...(win?.cutoff ? { cutoff: win.cutoff } : win ? { from: win.start, to: win.end } : {}),
  }).toString();
  const what = manualOnly ? "manual entries" : "kiosk or manual entries";
  const emptyText = win ? `No ${what} ${win.start === win.end && !win.cutoff ? "on" : "in"} ${win.label}.` : `No ${what} in the last 3 days.`;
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
        {manualOnly && <input type="hidden" name="show" value="manual" />}
        {win?.cutoff && <input type="hidden" name="cutoff" value={win.cutoff} />}
        {win && !win.cutoff && <><input type="hidden" name="from" value={win.start} /><input type="hidden" name="to" value={win.end} /></>}
        <button type="submit">Show</button>
      </form>

      <section className="card stack">
        <h2>Add a time entry</h2>
        <p className="muted">For a forgotten clock-in or clock-out. Each entry records who added it and why. A time in counts as the day&apos;s first punch and a time out as its last punch on the time record and payslip.</p>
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
          <label>Entry type
            <select name="direction" required defaultValue="">
              <option value="" disabled>Choose…</option>
              <option value="in">{DIRECTION_LABEL.in}</option>
              <option value="out">{DIRECTION_LABEL.out}</option>
            </select>
          </label>
          <label>Date and time<input type="datetime-local" name="at" defaultValue={nowLocal} required /></label>
          <label>Reason<input name="reason" placeholder="e.g. Forgot to clock out" required /></label>
          <button type="submit">Save entry</button>
        </form>
      </section>

      <p className="muted">To set up a store phone or tablet as a time clock, go to <Link className="link" href="/devices">Devices → Store time clock</Link>. Employee PINs and device IDs are under <Link className="link" href={`/employees/pins${store ? `?store=${store}` : ""}`}>Employees → Pins and Device IDs</Link>.</p>

      <h2>{win ? `${manualOnly ? "Manual" : "Kiosk and manual"} entries, ${win.label}` : `Recent ${manualOnly ? "manual" : "kiosk and manual"} entries`}</h2>
      <FilterForm className="toolbar">
        {store && <input type="hidden" name="store" value={store} />}
        <label>Show
          <select name="show" defaultValue={manualOnly ? "manual" : ""}>
            <option value="">Kiosk and manual entries</option>
            <option value="manual">Manual entries only</option>
          </select>
        </label>
        <label>Cut-off
          <select name="cutoff" defaultValue={win?.cutoff ?? ""}>
            <option value="">— Use dates —</option>
            {cutoffs.map((o) => <option key={o.start} value={o.start}>{cutoffLabel(o)}{o.start === current.start ? " (current)" : ""}</option>)}
          </select>
        </label>
        <label>From<input type="date" name="from" defaultValue={win && !win.cutoff ? win.start : ""} /></label>
        <label>To<input type="date" name="to" defaultValue={win && !win.cutoff ? win.end : ""} /></label>
        <button type="submit">Filter</button>
        {(win || manualOnly) && <Link className="link" href={`${PAGE}${store ? `?store=${store}` : ""}`}>Clear</Link>}
      </FilterForm>
      <p className="muted">Pick a cut-off, or a From date for a single day (add a To date for a range). With no dates the list shows the last 3 days.</p>
      <div className="table-wrap">
        <table className="freeze-first">
          <thead><tr><th>Employee</th><th>Store</th><th>Time</th><th>Type</th><th>Source</th><th>Note</th>{mayDelete && <th></th>}</tr></thead>
          <tbody>
            {recent.length === 0 && <tr><td colSpan={mayDelete ? 7 : 6} className="muted">{emptyText}</td></tr>}
            {recent.map((r) => (
              <tr key={r.id}>
                <td>{r.name} <span className="muted">{r.employee_no}</span></td>
                <td>{storeName.get(r.store_id) ?? "—"}</td>
                <td>{new Date(r.punched_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} {fmtTime(new Date(r.punched_at))}</td>
                <td>{isPunchDirection(r.direction) ? (r.direction === "in" ? "Time in" : "Time out") : <span className="muted">—</span>}</td>
                <td>{r.source === "kiosk" ? "Time clock" : "Admin entry"}</td>
                <td>{r.note ?? "—"}</td>
                {mayDelete && (
                  <td>
                    {r.source === "manual" && (
                      <DeleteEntry action={deleteEntry} id={r.id} view={filterQs}
                        label={`${r.name}'s ${new Date(r.punched_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} ${fmtTime(new Date(r.punched_at))} entry`} />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {recent.length >= limit && <p className="muted">Showing the latest {limit} entries. Narrow the dates or pick one store to see the rest.</p>}
    </>
  );
}
