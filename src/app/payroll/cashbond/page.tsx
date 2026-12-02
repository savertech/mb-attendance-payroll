import Link from "next/link";
import { sql } from "@/lib/db";
import { peso } from "../../format";
import { TableSearch } from "../../table-search";
import { PrintButton } from "../[id]/payslip/[employeeId]/print-button";
import { manilaDate } from "@/lib/attendance";
import { loadReturns } from "@/lib/cashbond";
import { returnCashbond, undoReturn } from "./actions";
import { SubmitButton } from "../submit-button";

export const dynamic = "force-dynamic";

type Row = {
  employee_id: string; name: string; employee_no: string; active: boolean; store: string;
  period_id: string; period_start: string; period_end: string; status: string; amount: string;
};

/**
 * CashBond held per employee: the "CashBond" deductions on their payslips (any spelling, e.g. "Cash Bond").
 * Finalized/paid payrolls count as deducted; draft payrolls are shown as pending.
 */
export default async function CashBond({ searchParams }: { searchParams: Promise<{ store?: string; show?: string; msg?: string; err?: string }> }) {
  const q = await searchParams;
  const store = /^[0-9a-f-]{36}$/i.test(q.store ?? "") ? q.store! : "";
  const showResigned = q.show !== "active";
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`;
  const rows = await sql<Row[]>`
    select i.employee_id, e.first_name || ' ' || e.last_name as name, e.employee_no, e.active, s.name as store,
           p.id as period_id, p.period_start::text, p.period_end::text, p.status, sum((d->>'amount')::numeric)::text as amount
    from payroll_items i
    join payroll_periods p on p.id = i.period_id
    join employees e on e.id = i.employee_id
    join stores s on s.id = e.store_id
    cross join lateral jsonb_array_elements(coalesce(i.details->'otherDeductions', '[]'::jsonb)) d
    where lower(regexp_replace(d->>'label', '[^A-Za-z]', '', 'g')) = 'cashbond'
      ${store ? sql`and e.store_id = ${store}` : sql``}
      ${showResigned ? sql`` : sql`and e.active`}
    group by i.employee_id, e.first_name, e.last_name, e.employee_no, e.active, s.name, p.id, p.period_start, p.period_end, p.status
    order by e.last_name, e.first_name, p.period_start`;

  const returns = await loadReturns();
  type Emp = { name: string; employeeNo: string; active: boolean; store: string; deducted: number; pending: number; returned: number; periods: Row[]; returns: typeof returns };
  const byEmp = new Map<string, Emp>();
  for (const r of rows) {
    const e = byEmp.get(r.employee_id) ?? byEmp.set(r.employee_id, { name: r.name, employeeNo: r.employee_no, active: r.active, store: r.store, deducted: 0, pending: 0, returned: 0, periods: [], returns: [] }).get(r.employee_id)!;
    if (r.status === "draft") e.pending += Number(r.amount); else e.deducted += Number(r.amount);
    e.periods.push(r);
  }
  for (const r of returns) {
    const e = byEmp.get(r.employee_id);
    if (!e) continue; // filtered out by store / active
    e.returned += Number(r.amount);
    e.returns.push(r);
  }
  const bal = (e: Emp) => Math.round((e.deducted - e.returned) * 100) / 100;
  const emps = [...byEmp.entries()];
  const total = emps.reduce((a, [, e]) => a + e.deducted, 0);
  const returnedTotal = emps.reduce((a, [, e]) => a + e.returned, 0);
  const held = emps.reduce((a, [, e]) => a + bal(e), 0);
  const pending = emps.reduce((a, [, e]) => a + e.pending, 0);
  const today = manilaDate(new Date());

  return (
    <>
      <p className="muted">
        CashBond taken from each employee&apos;s pay, to be returned when they resign. It adds up every deduction named CashBond
        (set under <Link className="link" href="/payroll/deductions">Deductions</Link>) on finalized payrolls. Amounts on payrolls not yet
        finalized are shown as pending. When someone resigns, open their name and use <b>Return CashBond</b> to record the refund.
      </p>
      {q.msg && <p className={`notice${q.err ? " error" : ""}`}>{q.msg}</p>}
      <form className="toolbar no-print" key={`${store}|${showResigned}`}>
        <label>Store
          <select name="store" defaultValue={store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Employees
          <select name="show" defaultValue={showResigned ? "all" : "active"}>
            <option value="all">Active and resigned</option>
            <option value="active">Active only</option>
          </select>
        </label>
        <button type="submit" className="secondary">Show</button>
        <PrintButton />
      </form>
      <section className="kpis">
        <div className="kpi"><span>Employees with CashBond</span><b>{emps.length}</b></div>
        <div className="kpi"><span>Total CashBond held</span><b>{peso(held)}</b></div>
        {returnedTotal > 0 && <div className="kpi"><span>Returned so far</span><b>{peso(returnedTotal)}</b></div>}
        {pending > 0 && <div className="kpi"><span>Pending (draft payrolls)</span><b>{peso(pending)}</b></div>}
      </section>
      {emps.length > 0 && <TableSearch tableId="cashbond" placeholder="Search employee name or ID" />}
      <div className="table-wrap">
        <table id="cashbond">
          <thead><tr><th>Employee</th><th>Store</th><th className="num">Cut-offs</th><th className="num">Pending</th><th className="num">Deducted</th><th className="num">Returned</th><th className="num">Balance</th></tr></thead>
          <tbody>
            {emps.length === 0 && <tr><td colSpan={7} className="muted">No CashBond deductions yet. Add them on Payroll → Deductions with the type CashBond.</td></tr>}
            {emps.map(([id, e]) => (
              <tr key={id} data-search={`${e.name} ${e.employeeNo} ${e.store}`.toLowerCase()}>
                <td>
                  <details>
                    <summary><b>{e.name}</b> <span className="muted">{e.employeeNo}</span>{!e.active && <span className="chip">Resigned</span>}</summary>
                    <table className="days-detail">
                      <thead><tr><th>Cut-off</th><th>Status</th><th className="num">CashBond</th></tr></thead>
                      <tbody>
                        {e.periods.map((p) => (
                          <tr key={p.period_id}>
                            <td><Link className="link" href={`/payroll/${p.period_id}/payslip/${id}`}>{p.period_start} to {p.period_end}</Link></td>
                            <td><span className={`chip p-${p.status}`}>{p.status}</span></td>
                            <td className="num">{peso(Number(p.amount))}</td>
                          </tr>
                        ))}
                        {e.returns.map((r) => (
                          <tr key={r.id}>
                            <td>Returned {r.returned_on}{r.note ? ` · ${r.note}` : ""}{r.by ? <span className="muted"> · by {r.by}</span> : null}</td>
                            <td>
                              <form action={undoReturn} className="no-print">
                                <input type="hidden" name="id" value={r.id} />
                                <button type="submit" className="link-button">Undo</button>
                              </form>
                            </td>
                            <td className="num">({peso(Number(r.amount))})</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {bal(e) > 0 && (
                      <form action={returnCashbond} className="cashbond-return no-print">
                        <input type="hidden" name="employee_id" value={id} />
                        <input type="hidden" name="balance" value={bal(e)} />
                        <b>Return CashBond</b>
                        <label>Amount (₱)<input type="number" name="amount" min="0.01" step="0.01" max={bal(e)} defaultValue={bal(e)} required /></label>
                        <label>Date returned<input type="date" name="returned_on" defaultValue={today} required /></label>
                        <label>Note<input name="note" maxLength={300} placeholder="e.g. Resigned Dec 15, final pay" /></label>
                        <label className="check-label"><input type="checkbox" name="stop" defaultChecked /> Stop their repeating CashBond deduction</label>
                        <div><SubmitButton pending="Saving…">Record return</SubmitButton></div>
                      </form>
                    )}
                  </details>
                </td>
                <td>{e.store}</td>
                <td className="num">{e.periods.length}</td>
                <td className="num">{e.pending ? peso(e.pending) : "—"}</td>
                <td className="num">{peso(e.deducted)}</td>
                <td className="num">{e.returned ? `(${peso(e.returned)})` : "—"}</td>
                <td className="num"><b>{peso(bal(e))}</b>{bal(e) <= 0 && e.returned > 0 && <div><span className="chip">Returned</span></div>}</td>
              </tr>
            ))}
          </tbody>
          {emps.length > 0 && (
            <tfoot><tr><td colSpan={3}>Total</td><td className="num">{pending ? peso(pending) : "—"}</td><td className="num">{peso(total)}</td><td className="num">{returnedTotal ? `(${peso(returnedTotal)})` : "—"}</td><td className="num">{peso(held)}</td></tr></tfoot>
          )}
        </table>
      </div>
    </>
  );
}
