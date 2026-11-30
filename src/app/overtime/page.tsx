import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { fmtTime } from "../format";

export const dynamic = "force-dynamic";

async function decide(formData: FormData) {
  "use server";
  const employeeId = String(formData.get("employee_id"));
  const date = String(formData.get("work_date"));
  const approve = formData.get("decision") === "approve";
  const minutes = Math.max(1, Math.floor(Number(formData.get("minutes")) || 0));
  await sql`
    insert into overtime_requests (employee_id, work_date, minutes, status, decided_at)
    values (${employeeId}, ${date}, ${minutes}, ${approve ? "approved" : "rejected"}, now())
    on conflict (employee_id, work_date) do update set minutes = excluded.minutes, status = excluded.status, decided_at = now()`;
  revalidatePath("/overtime");
}

export default async function Overtime() {
  // OT shows up here after a payroll compute fills attendance_days (claimable = time past shift end).
  const rows = await sql<{ employee_id: string; work_date: string; name: string; store: string; time_out: Date | null; claimable: number; status: string | null; approved: number | null }[]>`
    select a.employee_id, a.work_date::text, e.first_name || ' ' || e.last_name as name, s.name as store, a.time_out,
           a.overtime_claimable_minutes as claimable, r.status, r.minutes as approved
    from attendance_days a join employees e on e.id = a.employee_id join stores s on s.id = a.store_id
    left join overtime_requests r on r.employee_id = a.employee_id and r.work_date = a.work_date
    where a.overtime_claimable_minutes > 0 and a.work_date >= current_date - 45
    order by (r.status is null) desc, a.work_date desc, s.name`;
  return (
    <>
      <div className="head"><h1>Overtime approvals</h1><span className="muted">Only approved minutes are paid. Recompute payroll after deciding.</span></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Employee</th><th>Store</th><th>Time out</th><th className="num">Worked past shift</th><th>Decision</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="muted">No overtime to review.</td></tr>}
            {rows.map((r) => (
              <tr key={r.employee_id + r.work_date}>
                <td>{r.work_date}</td><td>{r.name}</td><td>{r.store}</td><td>{fmtTime(r.time_out)}</td>
                <td className="num">{r.claimable} min</td>
                <td>
                  <form action={decide} className="inline">
                    <input type="hidden" name="employee_id" value={r.employee_id} />
                    <input type="hidden" name="work_date" value={r.work_date} />
                    <input type="number" name="minutes" min={1} max={r.claimable} defaultValue={r.approved ?? r.claimable} className="small" aria-label="Minutes to approve" />
                    <button name="decision" value="approve" type="submit">Approve</button>
                    <button name="decision" value="reject" type="submit" className="secondary">Reject</button>
                    {r.status && <span className={`chip p-${r.status}`}>{r.status}{r.status === "approved" ? ` ${r.approved} min` : ""}</span>}
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
