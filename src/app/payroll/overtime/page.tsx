import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fmtTime, peso } from "../../format";
import Link from "next/link";
import { BulkBar, SelectAll } from "./bulk";
import { FilterForm } from "../../filter-form";
import { TableSearch } from "../../table-search";
import { loadEmploymentStatuses } from "@/lib/employment-status";
import { ensureSeparationDates } from "@/lib/separation";
import { EMPLOYEE_OT_JOIN, ensureOvertimeRates, OT_UNIT_LABEL } from "@/lib/pay-rates";
import { overtimePayFor } from "@/lib/payroll";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { looksLikeProblem } from "@/lib/notice";

export const dynamic = "force-dynamic";

const FORM_ID = "ot-form";
const PAGE = "/payroll/overtime";
/** Back to the page with the filters the user had, so a decision does not reset them. */
const backTo = (fd: FormData, msg?: string) => {
  const b = String(fd.get("back") ?? "");
  const base = b === PAGE || b.startsWith(`${PAGE}?`) ? b : PAGE;
  return msg ? `${base}${base.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}` : base;
};
const keyOf = (employeeId: string, date: string) => `${employeeId}|${date}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One form for the whole table. A row's own Approve/Reject button sends name="one" value="approve|<key>";
 * the bulk bar sends name="bulk" with the ticked rows in "sel". Minutes come from each row's "m:<key>" field.
 */
async function decide(formData: FormData) {
  "use server";
  // Role Access "Approve/Reject Overtime", checked on the server too.
  if (!(await can(await currentAccount(), "overtime.decide"))) redirect(backTo(formData, "Not changed: your account is not allowed to approve or reject overtime."));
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
  if (decision !== "approve" && decision !== "reject") redirect(backTo(formData));
  const items = [...new Set(keys)]
    .map((k) => {
      const [employeeId, date] = k.split("|");
      return { k, employeeId, date };
    })
    .filter((x) => UUID.test(x.employeeId ?? "") && /^\d{4}-\d{2}-\d{2}$/.test(x.date ?? ""));
  if (items.length === 0) redirect(backTo(formData, "Nothing selected."));

  const approve = decision === "approve";
  let done = 0;
  await sql.begin(async (tx) => {
    for (const x of items) {
      const minutes = Math.max(1, Math.floor(Number(formData.get(`m:${x.k}`)) || 0));
      // Never approve more than the minutes actually worked past the shift.
      const r = await tx`
        insert into overtime_requests (employee_id, work_date, minutes, status, decided_at)
        select a.employee_id, a.work_date, least(${minutes}::int, a.overtime_claimable_minutes), ${approve ? "approved" : "rejected"}, now()
        from attendance_days a join employees e on e.id = a.employee_id
        where (e.active or a.work_date <= e.separated_on) and a.employee_id = ${x.employeeId}::uuid and a.work_date = ${x.date}::date and a.overtime_claimable_minutes > 0
        on conflict (employee_id, work_date) do update set minutes = excluded.minutes, status = excluded.status, decided_at = now()`;
      done += r.count;
    }
  });
  revalidatePath("/payroll/overtime");
  const verb = approve ? "Approved" : "Rejected";
  redirect(backTo(formData, `${verb} ${done} overtime ${done === 1 ? "entry" : "entries"}. Recompute payroll to apply.`));
}

export default async function Overtime({ searchParams }: { searchParams: Promise<{ msg?: string; store?: string; emp?: string }> }) {
  const { msg, store: storeParam, emp: empParam } = await searchParams;
  const storeId = UUID.test(storeParam ?? "") ? storeParam! : "";
  const statuses = await loadEmploymentStatuses();
  const emp = empParam === "none" || statuses.includes(empParam ?? "") ? empParam! : "";
  const qs = new URLSearchParams({ ...(storeId ? { store: storeId } : {}), ...(emp ? { emp } : {}) }).toString();
  const here = qs ? `${PAGE}?${qs}` : PAGE;
  const stores = await sql<{ id: string; name: string }[]>`select id::text, name from stores order by name`;
  const allowed = await can(await currentAccount(), "overtime.decide");
  await ensureSeparationDates();
  await ensureOvertimeRates();
  // OT shows up here after a payroll compute fills attendance_days (claimable = time past shift end).
  const rows = await sql<{ employee_id: string; work_date: string; name: string; employee_no: string; store: string; time_out: Date | null; claimable: number; status: string | null; approved: number | null; ot_name: string | null; ot_unit: "hour" | "30min" | null; ot_amount: string | null; rate_name: string | null }[]>`
    select a.employee_id, a.work_date::text, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, a.time_out,
           a.overtime_claimable_minutes as claimable, r.status, r.minutes as approved,
           eo.name as ot_name, eo.unit as ot_unit, eo.amount::text as ot_amount, epr.name as rate_name
    from attendance_days a join employees e on e.id = a.employee_id join stores s on s.id = a.store_id
    ${sql.unsafe(EMPLOYEE_OT_JOIN)}
    left join overtime_requests r on r.employee_id = a.employee_id and r.work_date = a.work_date
    where a.overtime_claimable_minutes > 0 and a.work_date >= current_date - 45
      -- Separated employees: only days up to their separation date.
      and (e.active or a.work_date <= e.separated_on)
      ${storeId ? sql`and a.store_id = ${storeId}::uuid` : sql``}
      ${emp === "none" ? sql`and e.employment_status is null` : emp ? sql`and e.employment_status = ${emp}` : sql``}
    order by (r.status is null) desc, a.work_date desc, s.name`;
  return (
    <>
      <p className="muted">
        Overtime approvals: only approved minutes are paid, at the overtime rate on <Link className="link" href="/settings/rates">Settings → Rates</Link>
        {" "}linked to each employee&apos;s Rate type (whole hours or 30-minute blocks per day; no overtime rate = not paid). Recompute payroll after deciding.
      </p>
      {msg && <p className={`notice ${looksLikeProblem(msg) ? "error" : "success"}`}>{msg}</p>}
      {!allowed && <p className="notice">Your account can view overtime but not approve or reject it (Settings → Accounts → Role Access).</p>}
      <FilterForm className="toolbar no-print">
        <label>Store
          <select name="store" defaultValue={storeId}>
            <option value="">All stores</option>
            {stores.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
          </select>
        </label>
        <label>Employment
          <select name="emp" defaultValue={emp}>
            <option value="">All</option>
            {statuses.map((x) => <option key={x} value={x}>{x}</option>)}
            <option value="none">Not set</option>
          </select>
        </label>
        <button type="submit" className="secondary">Show</button>
        {(storeId || emp) && <Link className="link" href={PAGE}>Clear</Link>}
      </FilterForm>
      {rows.length > 0 && allowed && <BulkBar formId={FORM_ID} />}
      {/* Live search; rows it hides are unticked and skipped by Select all, so bulk actions only reach rows on screen. */}
      {rows.length > 0 && <TableSearch key={here} tableId="ot-table" placeholder="Search employee name or ID" />}
      <form id={FORM_ID} action={decide} noValidate>
        <input type="hidden" name="back" value={here} />
        <div className="table-wrap">
          <table className="ot-table" id="ot-table">
            <thead>
              <tr>
                <th className="check">{rows.length > 0 && allowed && <SelectAll formId={FORM_ID} />}</th>
                <th>Date</th><th>Employee</th><th>Store</th><th>Time out</th><th className="num">Worked past shift</th><th className="num">Overtime pay</th><th>Decision</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={8} className="muted">{storeId || emp ? "No overtime matches these filters." : "No overtime to review."}</td></tr>}
              {rows.map((r) => {
                const k = keyOf(r.employee_id, r.work_date);
                return (
                  <tr key={k} data-search={`${r.name} ${r.employee_no}`.toLowerCase()}>
                    <td className="check">
                      {allowed && <input type="checkbox" name="sel" value={k} aria-label={`Select ${r.name} ${r.work_date}`} />}
                    </td>
                    <td>{r.work_date}</td><td><span className="emp-name">{r.name}</span> <span className="muted">{r.employee_no}</span></td><td>{r.store}</td><td>{fmtTime(r.time_out)}</td>
                    <td className="num">{r.claimable} min</td>
                    <td className="num" title={r.ot_unit ? `${r.ot_name}: ${peso(Number(r.ot_amount))} ${OT_UNIT_LABEL[r.ot_unit]}` : "No overtime rate set"}>
                      {(() => {
                        const rate = r.ot_unit ? { unit: r.ot_unit, amount: Number(r.ot_amount) } : null;
                        if (!rate) return <span className="muted">No overtime rate<div className="small-note">{r.rate_name ? `Rate type "${r.rate_name}" has none linked` : "Custom rate: none picked on profile"}</div></span>;
                        if (r.status === "approved") return peso(overtimePayFor(r.approved ?? 0, rate));
                        if (r.status === "rejected") return <span className="muted">—</span>;
                        return <span className="muted">{peso(overtimePayFor(r.claimable, rate))} if all approved</span>;
                      })()}
                      {r.ot_unit && <div className="small-note muted">{peso(Number(r.ot_amount))} {OT_UNIT_LABEL[r.ot_unit]}</div>}
                    </td>
                    <td>
                      <span className="inline">
                        {allowed && <>
                          <input type="number" name={`m:${k}`} min={1} max={r.claimable} defaultValue={r.approved ?? r.claimable} className="small" aria-label="Minutes to approve" />
                          <button name="one" value={`approve:${k}`} type="submit">Approve</button>
                          <button name="one" value={`reject:${k}`} type="submit" className="secondary">Reject</button>
                        </>}
                        {!allowed && !r.status && <span className="chip p-pending">waiting</span>}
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
