import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { peso } from "../../../../format";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

const uuid = /^[0-9a-f-]{36}$/i;

export default async function Payslip({ params }: { params: Promise<{ id: string; employeeId: string }> }) {
  const { id, employeeId } = await params;
  if (!uuid.test(id) || !uuid.test(employeeId)) notFound();
  const [i] = await sql<Record<string, string & { warnings?: string[] }>[]>`
    select e.first_name || ' ' || e.last_name as name, e.employee_no, e.rate_type, e.rate::text, s.name as store,
           p.period_start::text, p.period_end::text, p.pay_date::text, p.status,
           i.days_present::text, i.regular_hours::text, i.late_minutes::text, i.undertime_minutes::text, i.overtime_hours::text,
           i.basic_pay::text, i.late_undertime_deduction::text, i.premium_pay::text, i.holiday_pay::text, i.overtime_pay::text,
           i.night_diff_pay::text, i.gross_pay::text, i.sss_ee::text, i.philhealth_ee::text, i.pagibig_ee::text,
           i.withholding_tax::text, i.cash_advance_total::text, i.total_deductions::text, i.net_pay::text, i.details
    from payroll_items i join employees e on e.id = i.employee_id join stores s on s.id = i.store_id
    join payroll_periods p on p.id = i.period_id
    where i.period_id = ${id} and i.employee_id = ${employeeId}`;
  if (!i) notFound();
  const details = i.details as unknown as { otherDeductions?: { label: string; amount: number; remarks?: string }[] };
  const n = (k: string) => Number(i[k]);
  const line = (label: string, v: number, neg = false) =>
    v ? <tr key={label}><td>{label}</td><td className="num">{neg ? `(${peso(v)})` : peso(v)}</td></tr> : null;

  return (
    <>
      <div className="no-print toolbar">
        <Link href={`/payroll/${id}`} className="muted">← Back to payroll</Link>
        <PrintButton />
      </div>
      <article className="payslip">
        <header>
          <div><b>PAYSLIP</b><div className="muted">{i.store}</div></div>
          <div className="right">
            <div>Period: {i.period_start} to {i.period_end}</div>
            <div>Pay date: {i.pay_date}{i.status === "draft" ? " (draft)" : ""}</div>
          </div>
        </header>
        <div className="who">
          <div><span className="muted">Employee</span><b>{i.name}</b></div>
          <div><span className="muted">ID</span><b>{i.employee_no}</b></div>
          <div><span className="muted">Rate</span><b>{peso(n("rate"))} / {i.rate_type === "daily" ? "day" : "hour"}</b></div>
          <div><span className="muted">Days worked</span><b>{n("days_present")}</b></div>
          <div><span className="muted">Late / undertime</span><b>{n("late_minutes")} / {n("undertime_minutes")} min</b></div>
          <div><span className="muted">Overtime</span><b>{n("overtime_hours")} h</b></div>
        </div>
        <div className="cols">
          <table>
            <thead><tr><th>Earnings</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {line("Basic pay", n("basic_pay"))}
              {line("Late / undertime", n("late_undertime_deduction"), true)}
              {line("Rest day / holiday premium", n("premium_pay"))}
              {line("Holiday pay", n("holiday_pay"))}
              {line("Overtime pay", n("overtime_pay"))}
              {line("Night differential", n("night_diff_pay"))}
            </tbody>
            <tfoot><tr><td>Gross pay</td><td className="num">{peso(n("gross_pay"))}</td></tr></tfoot>
          </table>
          <table>
            <thead><tr><th>Deductions</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {line("SSS", n("sss_ee"))}
              {line("PhilHealth", n("philhealth_ee"))}
              {line("Pag-IBIG", n("pagibig_ee"))}
              {line("Withholding tax", n("withholding_tax"))}
              {line("Cash advance", n("cash_advance_total"))}
              {(details.otherDeductions ?? []).map((d, k) => (
                <tr key={`other-${k}`}>
                  <td>{d.label}{d.remarks && <div className="remarks">{d.remarks}</div>}</td>
                  <td className="num">{peso(d.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>Total deductions</td><td className="num">{peso(n("total_deductions"))}</td></tr></tfoot>
          </table>
        </div>
        <div className="net"><span>NET PAY</span><b>{peso(n("net_pay"))}</b></div>
        <div className="sign"><div>Received by</div><div>Date</div></div>
      </article>
    </>
  );
}
