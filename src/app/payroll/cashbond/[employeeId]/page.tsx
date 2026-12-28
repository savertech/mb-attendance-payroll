import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { manilaDate } from "@/lib/attendance";
import { loadCashbondRows, loadReturns } from "@/lib/cashbond";
import { peso } from "../../../format";
import { PrintButton } from "../../[id]/payslip/[employeeId]/print-button";

export const dynamic = "force-dynamic";

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One employee's CashBond statement: deductions per cut-off, returns and balance. Printable. */
export default async function CashbondStatement({ params }: { params: Promise<{ employeeId: string }> }) {
  const { employeeId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(employeeId)) notFound();
  const [emp] = await sql<{ name: string; employee_no: string; store: string; active: boolean; date_hired: string | null }[]>`
    select e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, e.active, e.hired_on::text as date_hired
    from employees e join stores s on s.id = e.store_id where e.id = ${employeeId}`;
  if (!emp) notFound();
  const rows = await loadCashbondRows({ employeeId });
  const returns = (await loadReturns()).filter((r) => r.employee_id === employeeId);

  type Line = { date: string; what: string; status?: string; deducted: number; returned: number; href?: string };
  const lines: Line[] = [
    ...rows.map((r) => ({
      date: r.pay_date, what: `Payroll ${fmt(r.period_start)} – ${fmt(r.period_end)}`, status: r.status,
      deducted: Number(r.amount), returned: 0, href: `/payroll/${r.period_id}/payslip/${employeeId}`,
    })),
    ...returns.map((r) => ({ date: r.returned_on, what: `CashBond returned${r.note ? ` · ${r.note}` : ""}`, deducted: 0, returned: Number(r.amount) })),
  ].sort((a, b) => a.date.localeCompare(b.date) || b.deducted - a.deducted);

  let running = 0;
  const deducted = lines.filter((l) => l.status !== "draft").reduce((a, l) => a + l.deducted, 0);
  const pending = lines.filter((l) => l.status === "draft").reduce((a, l) => a + l.deducted, 0);
  const returned = lines.reduce((a, l) => a + l.returned, 0);
  const balance = Math.round((deducted - returned) * 100) / 100;

  return (
    <>
      <div className="no-print toolbar">
        <Link href="/payroll/cashbond" className="muted">← CashBond</Link>
        <PrintButton />
      </div>
      <article className="payslip">
        <header>
          <div><b>CASHBOND STATEMENT</b><div className="muted">{emp.store}</div></div>
          <div className="right"><div>As of {fmt(manilaDate(new Date()))}</div></div>
        </header>
        <div className="who">
          <div><span className="muted">Employee</span><b>{emp.name}</b></div>
          <div><span className="muted">ID</span><b>{emp.employee_no}</b></div>
          <div><span className="muted">Status</span><b>{emp.active ? "Active" : "Resigned"}</b></div>
          {emp.date_hired && <div><span className="muted">Date hired</span><b>{fmt(emp.date_hired)}</b></div>}
        </div>
        <section className="time-record">
          <table>
            <thead><tr><th>Date</th><th>Details</th><th className="num">Deducted</th><th className="num">Returned</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={5} className="muted">No CashBond deducted yet.</td></tr>}
              {lines.map((l, k) => {
                if (l.status !== "draft") running += l.deducted - l.returned;
                return (
                  <tr key={k} className={l.status === "draft" ? "tr-day_off" : ""}>
                    <td>{fmt(l.date)}</td>
                    <td>{l.href ? <Link className="link" href={l.href}>{l.what}</Link> : l.what}{l.status === "draft" && " (not finalized yet)"}</td>
                    <td className="num">{l.deducted ? peso(l.deducted) : "—"}</td>
                    <td className="num">{l.returned ? `(${peso(l.returned)})` : "—"}</td>
                    <td className="num">{l.status === "draft" ? "—" : peso(running)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr><td colSpan={2}>Total</td><td className="num">{peso(deducted)}</td><td className="num">{returned ? `(${peso(returned)})` : "—"}</td><td className="num">{peso(balance)}</td></tr>
            </tfoot>
          </table>
        </section>
        {pending > 0 && <p className="muted small-note">{peso(pending)} more is on a payroll that isn&apos;t finalized yet, and is not in the balance.</p>}
        <div className="net"><span>CASHBOND BALANCE</span><b>{peso(balance)}</b></div>
        <div className="sign"><div>Received by</div><div>Date</div></div>
      </article>
    </>
  );
}
