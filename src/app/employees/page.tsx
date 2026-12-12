import Link from "next/link";
import { ensureSeparationDates } from "@/lib/separation";
import { FilterForm } from "../filter-form";
import { sql } from "@/lib/db";
import { peso } from "../format";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { loadEmploymentStatuses } from "@/lib/employment-status";
import { setEmploymentStatus } from "./actions";
import { SelectAll } from "./select-all";
import { BulkDelete } from "./bulk-delete";
import { FlashNotice } from "../flash-notice";
import { SubTabs } from "../sub-tabs";
import { EMPLOYEE_TABS } from "./tabs";

export const dynamic = "force-dynamic";

export default async function Employees({ searchParams }: { searchParams: Promise<{ q?: string; store?: string; status?: string; emp?: string; msg?: string; err?: string }> }) {
  const { q = "", store = "", status = "active", emp = "", msg, err } = await searchParams;
  const statuses = await loadEmploymentStatuses();
  const me = await currentAccount();
  const canEdit = me?.role !== "supervisor" && (await can(me, "employees.edit"));
  const isAdmin = me?.role === "admin";
  const back = `/employees?${new URLSearchParams({ q, store, status, emp })}`;
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores order by name`;
  await ensureSeparationDates();
  const like = `%${q.trim()}%`;
  const rows = await sql<{ id: string; employee_no: string; name: string; position: string | null; employment_status: string | null; store: string; rate_type: string; rate: string; device_user_id: string | null; active: boolean; separated_on: string | null; shift: string | null }[]>`
    select e.id, e.employee_no, e.last_name || ', ' || e.first_name as name, e.position, e.employment_status, e.separated_on::text, s.name as store, e.rate_type, e.rate::text,
           e.device_user_id, e.active, sh.name as shift
    from employees e join stores s on s.id = e.store_id left join shifts sh on sh.id = e.shift_id
    where true
      ${q.trim() ? sql`and (e.first_name ilike ${like} or e.last_name ilike ${like} or e.employee_no ilike ${like} or e.device_user_id ilike ${like} or e.position ilike ${like})` : sql``}
      ${/^[0-9a-f-]{36}$/i.test(store) ? sql`and e.store_id = ${store}` : sql``}
      ${emp === "none" ? sql`and e.employment_status is null` : emp ? sql`and e.employment_status = ${emp}` : sql``}
      ${status === "all" ? sql`` : status === "inactive" ? sql`and not e.active` : sql`and e.active`}
    order by e.last_name, e.first_name
    limit 500`;
  return (
    <>
      <div className="head">
        <h1>Employees</h1>
        <span className="muted">{rows.length} shown</span>
        <Link href="/employees/new" className="button">Add employee</Link>
      </div>
      <SubTabs tabs={EMPLOYEE_TABS} label="Employees" />
      {msg && <FlashNotice text={msg} kind={err ? "error" : "success"} seconds={err ? 15 : 10} />}
      <FilterForm className="toolbar">
        <label>Search<input name="q" defaultValue={q} placeholder="Name, employee no., device ID, position" /></label>
        <label>Store
          <select name="store" defaultValue={store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Status
          <select name="status" defaultValue={status}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
          </select>
        </label>
        <label>Employment
          <select name="emp" defaultValue={emp}>
            <option value="">All</option>
            {statuses.map((x) => <option key={x} value={x}>{x}</option>)}
            <option value="none">Not set</option>
          </select>
        </label>
        <button type="submit" className="secondary">Filter</button>
      </FilterForm>
      <form action={setEmploymentStatus} id="bulk-emp">
      <input type="hidden" name="back" value={back} />
      {(canEdit || isAdmin) && rows.length > 0 && (
        <div className="toolbar bulk-emp">
          {canEdit && <>
            <span className="muted">For ticked employees, set employment status to</span>
            <select name="employment_status" defaultValue={statuses[0] ?? ""} aria-label="Employment status">
              {statuses.map((x) => <option key={x} value={x}>{x}</option>)}
              <option value="">Not set</option>
            </select>
            <button type="submit" className="secondary">Apply</button>
            <Link className="link small-note" href="/settings/employment-status">Manage statuses</Link>
          </>}
          {isAdmin && <BulkDelete formId="bulk-emp" />}
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr>{(canEdit || isAdmin) && <th className="check"><SelectAll name="ids" /></th>}<th>Employee</th><th>No.</th><th>Position</th><th>Employment</th><th>Store</th><th>Shift</th><th className="num">Rate</th><th>Device ID</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={10} className="muted">No employees found.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                {(canEdit || isAdmin) && <td className="check"><input type="checkbox" name="ids" value={r.id} aria-label={`Select ${r.name}`} /></td>}
                <td><Link className="link" href={`/employees/${r.id}`}>{r.name}</Link>{!r.active && <span className="muted"> (separated{r.separated_on ? ` ${new Date(`${r.separated_on}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : ""})</span>}</td>
                <td>{r.employee_no}</td>
                <td>{r.position ?? "—"}</td>
                <td>{r.employment_status ?? <span className="muted">Not set</span>}</td>
                <td>{r.store}</td>
                <td>{r.shift ?? "—"}</td>
                <td className="num">{peso(Number(r.rate))}/{r.rate_type === "daily" ? "day" : "hr"}</td>
                <td>{r.device_user_id ?? <span className="chip p-draft">Not set</span>}</td>
                <td><Link className="link" href={`/employees/${r.id}`}>Edit</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </form>
    </>
  );
}
