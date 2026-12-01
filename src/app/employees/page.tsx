import Link from "next/link";
import { sql } from "@/lib/db";
import { peso } from "../format";

export const dynamic = "force-dynamic";

export default async function Employees({ searchParams }: { searchParams: Promise<{ q?: string; store?: string; status?: string; msg?: string }> }) {
  const { q = "", store = "", status = "active", msg } = await searchParams;
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores order by name`;
  const like = `%${q.trim()}%`;
  const rows = await sql<{ id: string; employee_no: string; name: string; position: string | null; store: string; rate_type: string; rate: string; device_user_id: string | null; active: boolean; shift: string | null }[]>`
    select e.id, e.employee_no, e.last_name || ', ' || e.first_name as name, e.position, s.name as store, e.rate_type, e.rate::text,
           e.device_user_id, e.active, sh.name as shift
    from employees e join stores s on s.id = e.store_id left join shifts sh on sh.id = e.shift_id
    where true
      ${q.trim() ? sql`and (e.first_name ilike ${like} or e.last_name ilike ${like} or e.employee_no ilike ${like} or e.device_user_id ilike ${like} or e.position ilike ${like})` : sql``}
      ${/^[0-9a-f-]{36}$/i.test(store) ? sql`and e.store_id = ${store}` : sql``}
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
      {msg && <p className="notice">{msg}</p>}
      <form className="toolbar">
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
        <button type="submit" className="secondary">Filter</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Employee</th><th>No.</th><th>Position</th><th>Store</th><th>Shift</th><th className="num">Rate</th><th>Device ID</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="muted">No employees found.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className={r.active ? "" : "inactive"}>
                <td><Link className="link" href={`/employees/${r.id}`}>{r.name}</Link>{!r.active && <span className="muted"> (inactive)</span>}</td>
                <td>{r.employee_no}</td>
                <td>{r.position ?? "—"}</td>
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
    </>
  );
}
