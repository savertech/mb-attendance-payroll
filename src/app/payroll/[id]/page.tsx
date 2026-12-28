import Link from "next/link";
import { FilterForm } from "../../filter-form";
import { TableSearch } from "../../table-search";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { finalizePayroll, getPeriod, payrollChanges, reopenPayroll, runPayroll, staleDeductions } from "@/lib/payroll-run";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { peso } from "../../format";
import { ensureHolidayPayTable } from "@/lib/holiday-pay";
import { SubmitButton } from "../submit-button";

export const dynamic = "force-dynamic";

async function run(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  await runPayroll(id);
  revalidatePath(`/payroll/${id}`);
}

async function finalize(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  // Recompute first so the finalized payslips include every deduction, OT approval and punch entered so far.
  await runPayroll(id);
  await finalizePayroll(id);
  redirect(`/payroll/${id}`);
}

async function reopen(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  // Role Access "Reopen Payroll for changes" (admins by default), checked on the server too.
  if (!(await can(await currentAccount(), "payroll.reopen"))) redirect(`/payroll/${id}`);
  await reopenPayroll(id);
  redirect(`/payroll/${id}`);
}

interface Item {
  employee_id: string; name: string; employee_no: string; store: string; days_present: string; late_minutes: number;
  overtime_hours: string; gross_pay: string; sss_ee: string; philhealth_ee: string; pagibig_ee: string;
  withholding_tax: string; cash_advance_total: string; other_deductions_total: string; net_pay: string;
  details: { warnings?: string[]; scheduleNotes?: string[]; holidayNotes?: string[] };
}

export default async function PeriodPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ store?: string }> }) {
  const { id } = await params;
  const { store } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const period = await getPeriod(id);
  if (!period) notFound();
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`;
  const items = await sql<Item[]>`
    select i.employee_id, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store,
           i.days_present::text, i.late_minutes, i.overtime_hours::text, i.gross_pay::text, i.sss_ee::text, i.philhealth_ee::text,
           i.pagibig_ee::text, i.withholding_tax::text, i.cash_advance_total::text, i.other_deductions_total::text, i.net_pay::text, i.details
    from payroll_items i join employees e on e.id = i.employee_id join stores s on s.id = i.store_id
    where i.period_id = ${id} ${store ? sql`and i.store_id = ${store}` : sql``}
    order by s.name, e.last_name, e.first_name`;
  const sum = (k: keyof Item) => items.reduce((a, i) => a + Number(i[k]), 0);
  const warnings = items.flatMap((i) => (i.details.warnings ?? []).map((w) => `${i.name}: ${w}`));
  const holidayNotes = items.flatMap((i) => (i.details.holidayNotes ?? []).map((w) => ({ name: i.name, note: w })));
  const scheduleNotes = items.flatMap((i) => (i.details.scheduleNotes ?? []).map((w) => ({ name: i.name, note: w })));
  await ensureHolidayPayTable();
  // Holidays ticked "Show on calendars" in Settings → Holidays.
  const calHolidays = await sql<{ d: string; name: string; kind: string; store: string | null }[]>`
    select h.holiday_date::text as d, h.name, h.kind, s.name as store from holidays h left join stores s on s.id = h.store_id
    where h.show_on_calendar and h.holiday_date between ${period.period_start}::date and ${period.period_end}::date
    order by h.holiday_date, h.name`;
  const draft = period.status === "draft";
  // Drafts: everything that changed since the last compute. Finalized: only deductions (they're locked otherwise).
  const changes = draft && items.length ? await payrollChanges(id) : null;
  const stale = draft ? [] : await staleDeductions(id);
  const canReopen = await can(await currentAccount(), "payroll.reopen");

  return (
    <>
      <Link href={`/payroll?group=${period.pay_group_id}`} className="muted">← Payroll Cut-off</Link>
      <div className="head">
        <h2>{period.period_start} to {period.period_end}</h2>
        <span className="chip" title="Pay group">{period.pay_group_name}</span>
        <span className={`chip p-${period.status}`}>{period.status}</span>
      </div>
      {calHolidays.length > 0 && (
        <p className="holiday-line">
          <span className="muted">Holidays in this cut-off:</span>{" "}
          {calHolidays.map((h) => (
            <span key={`${h.d}|${h.name}`} className="chip holiday-chip" title={h.store ? `${h.store} only` : "All stores"}>
              {new Date(`${h.d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" })} · {h.name}{h.store ? ` (${h.store})` : ""}
            </span>
          ))}
        </p>
      )}
      <div className="toolbar">
        {draft && (
          <form action={run}><input type="hidden" name="id" value={id} /><SubmitButton pending="Computing… please wait">{items.length ? "Recompute payroll" : "Compute payroll"}</SubmitButton></form>
        )}
        {draft && items.length > 0 && (
          <form action={finalize}><input type="hidden" name="id" value={id} /><SubmitButton pending="Finalizing… please wait">Recompute and finalize (locks period, applies cash advances)</SubmitButton></form>
        )}
        {period.status === "finalized" && canReopen && (
          <form action={reopen}><input type="hidden" name="id" value={id} /><SubmitButton className="secondary" pending="Reopening…">Reopen for changes</SubmitButton></form>
        )}
        <FilterForm className="inline">
          <select name="store" defaultValue={store ?? ""}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="submit" className="secondary">Filter</button>
        </FilterForm>
      </div>

      {changes && changes.employees.length > 0 && (
        <div className="warnbox recompute-notice">
          <p>
            <b>Payroll needs to be recomputed.</b> Changes were made after this payroll was last computed that affect{" "}
            {changes.employees.length} employee{changes.employees.length === 1 ? "" : "s"}:{" "}
            {changes.categories.map((c) => `${c.category} (${c.employees})`).join(", ")}.
          </p>
          <p>
            If recomputed now: total gross {peso(changes.totals.grossBefore)} → <b>{peso(changes.totals.grossAfter)}</b>,
            total net pay {peso(changes.totals.netBefore)} → <b>{peso(changes.totals.netAfter)}</b>.
            Click <b>Recompute payroll</b> to apply them; this notice clears after.
          </p>
          <details>
            <summary>See what changed</summary>
            <ul>
              {changes.employees.map((e) => (
                <li key={e.employeeId}>
                  <b>{e.name}</b> · {e.categories.join(", ")}
                  <ul>{e.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}

      {items.length > 0 && (
        <section className="kpis">
          <div className="kpi"><span>Employees</span><b>{items.length}</b></div>
          <div className="kpi"><span>Gross pay</span><b>{peso(sum("gross_pay"))}</b></div>
          <div className="kpi"><span>Gov&apos;t deductions</span><b>{peso(sum("sss_ee") + sum("philhealth_ee") + sum("pagibig_ee"))}</b></div>
          <div className="kpi"><span>Cash advances</span><b>{peso(sum("cash_advance_total"))}</b></div>
          <div className="kpi"><span>Net pay</span><b>{peso(sum("net_pay"))}</b></div>
        </section>
      )}

      {stale.length > 0 && (
        <p className="notice warn-notice">
          Deductions changed after this payroll was {draft ? "computed" : "finalized"}, so the payslips of {stale.slice(0, 3).join(", ")}
          {stale.length > 3 ? ` and ${stale.length - 3} more` : ""} don&apos;t show them yet.{" "}
          {draft ? <>Click <b>Recompute payroll</b> to apply them.</> : <>To apply them, {canReopen ? <>click <b>Reopen for changes</b>, then recompute and finalize again.</> : "ask someone allowed to reopen payroll to reopen it."}</>}
        </p>
      )}

      {holidayNotes.length > 0 && (
        <details className="warnbox schedule-check" open>
          <summary>Holiday pay: {holidayNotes.length} day(s) not approved. <Link className="link" href="/payroll/holiday-pay">Review holiday pay</Link></summary>
          <ul>{holidayNotes.map((w, i) => <li key={i}><b>{w.name}</b> · {w.note}</li>)}</ul>
        </details>
      )}
      {scheduleNotes.length > 0 && (
        <details className="warnbox schedule-check" open>
          <summary>Schedule check: {scheduleNotes.length} day(s) where the time records don&apos;t match the schedule</summary>
          <ul>{scheduleNotes.map((w, i) => <li key={i}><b>{w.name}</b> · {w.note}</li>)}</ul>
        </details>
      )}
      {warnings.length > 0 && (
        <details className="warnbox"><summary>{warnings.length} item(s) need attention</summary><ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>
      )}

      {items.length > 0 && <TableSearch tableId="payroll-items" placeholder="Search employee name or ID" />}
      <div className="table-wrap">
        <table id="payroll-items" className="freeze-first">
          <thead><tr>
            <th>Employee</th><th>Store</th><th className="num">Days</th><th className="num">Late (min)</th><th className="num">OT (h)</th>
            <th className="num">Gross</th><th className="num">SSS</th><th className="num">PhilHealth</th><th className="num">Pag-IBIG</th>
            <th className="num">Tax</th><th className="num">Cash adv.</th><th className="num">Other</th><th className="num">Net</th><th></th>
          </tr></thead>
          <tbody>
            {items.length === 0 && <tr><td colSpan={14} className="muted">Not computed yet. Press Compute payroll.</td></tr>}
            {items.map((i) => (
              <tr key={i.employee_id} data-search={`${i.name} ${i.employee_no} ${i.store}`.toLowerCase()}>
                <td>{i.name}<div className="muted">{i.employee_no}</div></td>
                <td>{i.store}</td>
                <td className="num">{Number(i.days_present)}</td>
                <td className="num">{i.late_minutes || "—"}</td>
                <td className="num">{Number(i.overtime_hours) || "—"}</td>
                <td className="num">{peso(Number(i.gross_pay))}</td>
                <td className="num">{peso(Number(i.sss_ee))}</td>
                <td className="num">{peso(Number(i.philhealth_ee))}</td>
                <td className="num">{peso(Number(i.pagibig_ee))}</td>
                <td className="num">{peso(Number(i.withholding_tax))}</td>
                <td className="num">{peso(Number(i.cash_advance_total))}</td>
                <td className="num">{peso(Number(i.other_deductions_total))}</td>
                <td className="num"><b>{peso(Number(i.net_pay))}</b></td>
                <td><Link className="link" href={`/payroll/${id}/payslip/${i.employee_id}`}>Payslip</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
