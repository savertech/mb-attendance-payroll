import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { manilaDate } from "@/lib/attendance";
import { loadCashAdvanceDetails, summarize } from "@/lib/cash-advance-details";
import { peso } from "../../../format";
import { PrintButton } from "../../../payroll/[id]/payslip/[employeeId]/print-button";

export const dynamic = "force-dynamic";

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One employee's cash advance statement: each advance and the installments paid on it. Printable. */
export default async function CashAdvanceStatement({ params }: { params: Promise<{ employeeId: string }> }) {
  const { employeeId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(employeeId)) notFound();
  const [emp] = await sql<{ name: string; employee_no: string; store: string; active: boolean; hired_on: string | null }[]>`
    select e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, e.active, e.hired_on::text
    from employees e join stores s on s.id = e.store_id where e.id = ${employeeId}`;
  if (!emp) notFound();
  const { advances, payments, pending } = await loadCashAdvanceDetails({ employeeId });
  const s = summarize(advances, pending);
  const newestFirst = [...advances].reverse();

  return (
    <>
      <div className="no-print toolbar">
        <Link href="/reports/cash-advance-details" className="muted">← Cash Advance Details</Link>
        <PrintButton />
      </div>
      <article className="payslip">
        <header>
          <div><b>CASH ADVANCE STATEMENT</b><div className="muted">{emp.store}</div></div>
          <div className="right"><div>As of {fmt(manilaDate(new Date()))}</div></div>
        </header>
        <div className="who">
          <div><span className="muted">Employee</span><b>{emp.name}</b></div>
          <div><span className="muted">ID</span><b>{emp.employee_no}</b></div>
          <div><span className="muted">Status</span><b>{emp.active ? "Active" : "Resigned"}</b></div>
          {emp.hired_on && <div><span className="muted">Date hired</span><b>{fmt(emp.hired_on)}</b></div>}
        </div>
        <div className="who">
          <div><span className="muted">Cash advances</span><b>{s.count}</b></div>
          <div><span className="muted">Total granted</span><b>{peso(s.granted)}</b></div>
          <div><span className="muted">Total paid</span><b>{peso(s.paid)}</b></div>
          {s.pending > 0 && <div><span className="muted">Pending (draft payroll)</span><b>{peso(s.pending)}</b></div>}
        </div>
        {newestFirst.length === 0 && <p className="muted">No cash advances.</p>}
        {newestFirst.map((a) => {
          const pays = payments.filter((p) => p.cash_advance_id === a.id);
          const waiting = pending.filter((p) => p.cash_advance_id === a.id);
          let left = a.amount;
          return (
            <section key={a.id} className="time-record ca-advance">
              <h3>
                {fmt(a.granted_on)} · {peso(a.amount)} <span className={`chip p-${a.status}`}>{a.status}</span>
                <span className="muted"> · {peso(a.installment)} per cut-off{a.note ? ` · ${a.note}` : ""}</span>
              </h3>
              <table>
                <thead><tr><th>Pay date</th><th>Cut-off</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
                <tbody>
                  <tr><td>{fmt(a.granted_on)}</td><td>Cash advance granted</td><td className="num">—</td><td className="num">{peso(a.amount)}</td></tr>
                  {pays.map((p) => {
                    left = Math.round((left - p.amount) * 100) / 100;
                    return (
                      <tr key={p.period_id}>
                        <td>{fmt(p.pay_date)}</td>
                        <td><Link className="link" href={`/payroll/${p.period_id}/payslip/${employeeId}`}>{fmt(p.period_start)} – {fmt(p.period_end)}</Link></td>
                        <td className="num">{peso(p.amount)}</td>
                        <td className="num">{peso(Math.max(0, left))}</td>
                      </tr>
                    );
                  })}
                  {waiting.map((p) => (
                    <tr key={`w-${p.period_id}`} className="tr-day_off">
                      <td>{fmt(p.pay_date)}</td>
                      <td>{fmt(p.period_start)} – {fmt(p.period_end)} (not finalized yet)</td>
                      <td className="num">{peso(p.amount)}</td>
                      <td className="num">—</td>
                    </tr>
                  ))}
                  {a.status === "cancelled" && <tr className="tr-day_off"><td></td><td>Cancelled, remaining balance not collected</td><td className="num">—</td><td className="num">—</td></tr>}
                </tbody>
                <tfoot><tr><td colSpan={2}>Paid on this advance</td><td className="num">{peso(a.paid)}</td><td className="num">{a.status === "cancelled" ? "—" : peso(a.balance)}</td></tr></tfoot>
              </table>
            </section>
          );
        })}
        <div className="net"><span>REMAINING BALANCE</span><b>{peso(s.balance)}</b></div>
        <div className="sign"><div>Employee signature</div><div>Date</div></div>
      </article>
    </>
  );
}
