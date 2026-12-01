import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fmtTime } from "../format";
import { BulkBar, SelectAll } from "./bulk";

export const dynamic = "force-dynamic";

const FORM_ID = "ot-form";
const keyOf = (employeeId: string, date: string) => `${employeeId}|${date}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One form for the whole table. A row's own Approve/Reject button sends name="one" value="approve|<key>";
 * the bulk bar sends name="bulk" with the ticked rows in "sel". Minutes come from each row's "m:<key>" field.
 */
async function decide(formData: FormData) {
  "use server";
  let decision: string;
  let keys: string[];
  const one = formData.get("one");
  if (one) {
    const s = String(one);
    const i = s.indexOf(":");
    decision = s.slice(0, i);
    keys = [s.slice(i + 1)];
  } else {
    decision = String(formData.get("bulk") ?? "");
    keys = formData.getAll("sel").map(String);
  }
  if (decision !== "approve" && decision !== "reject") redirect("/overtime");
  const items = [...new Set(keys)]
    .map((k) => {
      const [employeeId, date] = k.split("|");
      return { k, employeeId, date };
    })
    .filter((x) => UUID.test(x.employeeId ?? "") && /^\d{4}-\d{2}-\d{2}$/.test(x.date ?? ""));
  if (items.length === 0) redirect("/overtime?msg=" + encodeURIComponent("Nothing selected."));

  const approve = decision === "approve";
  let done = 0;
  await sql.begin(async (tx) => {
    for (const x of items) {
      const minutes = Math.max(1, Math.floor(Number(formData.get(`m:${x.k}`)) || 0));
      // Never approve more than the minutes actually worked past the shift.
      const r = await tx`
        insert into overtime_requests (employee_id, work_date, minutes, status, decided_at)
        select a.employee_id, a.work_date, least(${minutes}::int, a.overtime_claimable_minutes), ${approve ? "approved" : "rejected"}, now()
        from attendance_days a
        where a.employee_id = ${x.employeeId}::uuid and a.work_date = ${x.date}::date and a.overtime_claimable_minutes > 0
        on conflict (employee_id, work_date) do update set minutes = excluded.minutes, status = excluded.status, decided_at = now()`;
      done += r.count;
    }
  });
  revalidatePath("/overtime");
  const verb = approve ? "Approved" : "Rejected";
  redirect("/overtime?msg=" + encodeURIComponent(`${verb} ${done} overtime ${done === 1 ? "entry" : "entries"}. Recompute payroll to apply.`));
}

export default async function Overtime({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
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
      {msg && <p className="notice">{msg}</p>}
      {rows.length > 0 && <BulkBar formId={FORM_ID} />}
      <form id={FORM_ID} action={decide} noValidate>
        <div className="table-wrap">
          <table className="ot-table">
            <thead>
              <tr>
                <th className="check">{rows.length > 0 && <SelectAll formId={FORM_ID} />}</th>
                <th>Date</th><th>Employee</th><th>Store</th><th>Time out</th><th className="num">Worked past shift</th><th>Decision</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={7} className="muted">No overtime to review.</td></tr>}
              {rows.map((r) => {
                const k = keyOf(r.employee_id, r.work_date);
                return (
                  <tr key={k}>
                    <td className="check">
                      <input type="checkbox" name="sel" value={k} aria-label={`Select ${r.name} ${r.work_date}`} />
                    </td>
                    <td>{r.work_date}</td><td>{r.name}</td><td>{r.store}</td><td>{fmtTime(r.time_out)}</td>
                    <td className="num">{r.claimable} min</td>
                    <td>
                      <span className="inline">
                        <input type="number" name={`m:${k}`} min={1} max={r.claimable} defaultValue={r.approved ?? r.claimable} className="small" aria-label="Minutes to approve" />
                        <button name="one" value={`approve:${k}`} type="submit">Approve</button>
                        <button name="one" value={`reject:${k}`} type="submit" className="secondary">Reject</button>
                        {r.status && <span className={`chip p-${r.status}`}>{r.status}{r.status === "approved" ? ` ${r.approved} min` : ""}</span>}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </form>
    </>
  );
}
