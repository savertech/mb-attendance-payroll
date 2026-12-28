import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { ensureHalfDay } from "@/lib/half-day";
import { ensurePayGroups } from "@/lib/pay-groups";
import { peso } from "../../../../format";
import type { DayPay } from "@/lib/payroll";
import { PrintButton } from "./print-button";
import { PunchTime, ShiftCell } from "../../../time-record/day-rows";
import { loadDayShifts } from "@/lib/time-record";
import { ShiftColumn } from "./shift-column";

export const dynamic = "force-dynamic";

const uuid = /^[0-9a-f-]{36}$/i;
const STATUS: Record<string, string> = { present: "Present", absent: "Absent", incomplete: "No time out", day_off: "Day off", leave: "Leave" };
const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const hm = (min: number) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}` : "—");

export default async function Payslip({ params }: { params: Promise<{ id: string; employeeId: string }> }) {
  const { id, employeeId } = await params;
  if (!uuid.test(id) || !uuid.test(employeeId)) notFound();
  await ensurePayGroups();
  const [i] = await sql<Record<string, string & { warnings?: string[] }>[]>`
    select e.first_name || ' ' || e.last_name as name, e.employee_no, e.rate_type, e.rate::text, s.name as store,
           p.period_start::text, p.period_end::text, p.pay_date::text, p.status, g.name as pay_group,
           i.days_present::text, i.regular_hours::text, i.late_minutes::text, i.undertime_minutes::text, i.overtime_hours::text,
           i.basic_pay::text, i.late_undertime_deduction::text, i.premium_pay::text, i.holiday_pay::text, i.overtime_pay::text,
           i.night_diff_pay::text, i.gross_pay::text, i.sss_ee::text, i.philhealth_ee::text, i.pagibig_ee::text,
           i.withholding_tax::text, i.cash_advance_total::text, i.total_deductions::text, i.net_pay::text, i.details
    from payroll_items i join employees e on e.id = i.employee_id join stores s on s.id = i.store_id
    join payroll_periods p on p.id = i.period_id join pay_groups g on g.id = p.pay_group_id
    where i.period_id = ${id} and i.employee_id = ${employeeId}`;
  if (!i) notFound();
  await ensureHalfDay();
  const days = await sql<{ work_date: string; status: string; half_day: boolean; time_in: Date | null; time_out: Date | null; late_minutes: number; undertime_minutes: number; overtime_approved_minutes: number }[]>`
    select work_date::text, status, half_day, time_in, time_out, late_minutes, undertime_minutes, overtime_approved_minutes
    from attendance_days
    where employee_id = ${employeeId} and work_date between ${i.period_start}::date and ${i.period_end}::date
    order by work_date`;
  // The shift set in the Schedule (else the regular shift), the same as on Time Record.
  const shiftOf = await loadDayShifts(employeeId, i.period_start, i.period_end);
  const sumDays = (k: "late_minutes" | "undertime_minutes" | "overtime_approved_minutes") => days.reduce((a, d) => a + (d.status === "incomplete" ? 0 : d[k]), 0); // an unpaid day with no time out deducts nothing
  const details = i.details as unknown as { otherDeductions?: { label: string; amount: number; remarks?: string }[]; days?: DayPay[]; halfDays?: number; lateRatePerMinute?: number; nightDiffHours?: number; undertimeRate?: { unit: "minute" | "hour"; amount: number } };
  // Per-day gross pay, saved when the payroll was computed. Older payrolls don't have it until recomputed.
  const dayPay = details.days ? new Map(details.days.map((d) => [d.date, d])) : null;
  const payCell = (date: string) => {
    if (!dayPay) return <td className="num muted">—</td>;
    const x = dayPay.get(date);
    if (!x) return <td className="num">—</td>;
    const part = (label: string, v: number, neg = false) =>
      v ? <div key={label} className="pay-part">{label} {neg ? `(${peso(v)})` : peso(v)}</div> : null;
    return (
      <td className="num day-pay">
        <b>{peso(x.gross)}</b>
        {part(x.halfDay ? "Standard (half day)" : "Standard", x.basic)}
        {part("Late/UT", x.lateUt, true)}
        {part("Premium", x.premium)}
        {part("Holiday", x.holiday)}
        {part("OT", x.overtime)}
        {part(x.nightDiffHours ? `Night diff ${x.nightDiffHours} h` : "Night diff", x.nightDiff)}
      </td>
    );
  };
  const n = (k: string) => Number(i[k]);
  const line = (label: string, v: number, neg = false, note?: string) =>
    v ? <tr key={label}><td>{label}{note && <div className="remarks">{note}</div>}</td><td className="num">{neg ? `(${peso(v)})` : peso(v)}</td></tr> : null;
  const daily = i.rate_type === "daily";
  // Daily-rate employees are paid per day: show basic pay as days x daily rate (when it still matches the saved amount).
  const basicNote = daily && Math.abs(n("days_present") * n("rate") - n("basic_pay")) < 0.01
    ? `${n("days_present")} day${n("days_present") === 1 ? "" : "s"} × ${peso(n("rate"))}${details.halfDays ? ` (incl. ${details.halfDays} half day${details.halfDays === 1 ? "" : "s"} = 0.5 day each)` : ""}`
    : details.halfDays ? `incl. ${details.halfDays} half day${details.halfDays === 1 ? "" : "s"} at half pay` : undefined;
  const lateMin = n("late_minutes") + n("undertime_minutes");
  const perMinFormula = daily ? "(daily rate ÷ paid minutes of the shift)" : "(hourly rate ÷ 60)";
  // With a Late Rate Deduction for the store (Settings → Rates), late is a fixed peso amount per minute; undertime keeps the formula.
  // Undertime Rate Deduction: per minute, or per hour prorated by the minute (amount ÷ 60).
  const lateRate = details.lateRatePerMinute;
  const utRate = details.undertimeRate;
  const utText = utRate ? (utRate.unit === "hour" ? `(${peso(utRate.amount)} per hour ÷ 60)` : peso(utRate.amount)) : perMinFormula;
  const lateNote = !lateMin ? undefined : lateRate || utRate
    ? [n("late_minutes") ? `${n("late_minutes")} min late × ${lateRate ? peso(lateRate) : perMinFormula}` : "",
       n("undertime_minutes") ? `${n("undertime_minutes")} min undertime × ${utText}` : ""].filter(Boolean).join(" + ")
    : `${lateMin} min × ${perMinFormula}`;

  // Night differential: whole night hours (10 PM-6 AM) x the shift's ₱ per hour. One rate in the cutoff shows "N h × ₱X".
  const ndHours = details.nightDiffHours ?? 0;
  const ndRates = new Set((details.days ?? []).filter((d) => d.nightDiffHours).map((d) => (d.nightDiff / d.nightDiffHours!).toFixed(2)));
  const ndNote = !ndHours ? undefined
    : `${ndHours} hour${ndHours === 1 ? "" : "s"}${ndRates.size === 1 ? ` × ${peso(Number([...ndRates][0]))}` : ""} (whole hours from 10 PM to 6 AM)`;

  // Earnings: Standard pay (days x rate) minus late/undertime = Basic pay; Basic pay plus overtime and other
  // additions = Gross pay. With no additions, Basic pay is the Gross pay, so only the Gross pay line shows.
  const basicPay = Math.round((n("basic_pay") - n("late_undertime_deduction")) * 100) / 100;
  const hasExtras = [n("premium_pay"), n("holiday_pay"), n("overtime_pay"), n("night_diff_pay")].some(Boolean);

  // Name again above the time record table, so it can be checked without scrolling back up.
  const recordTitle = (
    <>
      <h3>Time record · {i.period_start} to {i.period_end}</h3>
      <div className="emp-name"><b>{i.name}</b> <span className="muted">{i.employee_no}</span></div>
    </>
  );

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
            <div>Period: {i.period_start} to {i.period_end} ({i.pay_group})</div>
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
              {line("Standard pay", n("basic_pay"), false, basicNote)}
              {line("Late / undertime", n("late_undertime_deduction"), true, lateNote)}
              {hasExtras && (
                <tr className="subtotal"><td>Basic pay</td><td className="num">{peso(basicPay)}</td></tr>
              )}
              {line("Rest day / holiday premium", n("premium_pay"))}
              {line("Holiday pay", n("holiday_pay"))}
              {line("Overtime pay", n("overtime_pay"))}
              {line("Night differential", n("night_diff_pay"), false, ndNote)}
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
        <section className="time-record">
          {days.length === 0 ? <>{recordTitle}<p className="muted">No time records for this cut-off. Recompute the payroll to fill them in.</p></> : (
            <ShiftColumn>
            {recordTitle}
            <table>
              <thead>
                <tr><th>Date</th><th>Status</th><th>Time in</th><th>Time out</th><th className="col-shift">Shift</th><th className="num">Late</th><th className="num">Undertime</th><th className="num">OT</th><th className="num">Gross pay</th></tr>
              </thead>
              <tbody>
                {days.map((d) => {
                  // A day off (no shift) with clock-ins is not paid: say so instead of just "Day off".
                  const notPaid = d.status === "day_off" && (d.time_in || d.time_out);
                  return (
                  <tr key={d.work_date} className={notPaid ? "tr-not_paid" : `tr-${d.status}`}>
                    <td>{fmtDay(d.work_date)}</td>
                    <td>{notPaid ? "Not paid" : d.status === "present" && d.half_day ? "Half day" : (STATUS[d.status] ?? d.status)}</td>
                    <td>{d.time_in ? <PunchTime at={new Date(d.time_in)} day={d.work_date} /> : "—"}</td>
                    <td>{d.time_out ? <PunchTime at={new Date(d.time_out)} day={d.work_date} /> : "—"}</td>
                    <td className="shift col-shift"><ShiftCell shift={shiftOf(d.work_date)} dayOffLabel="Day off" /></td>
                    <td className="num">{d.late_minutes ? `${d.late_minutes}m` : "—"}</td>
                    <td className="num">{d.undertime_minutes ? `${d.undertime_minutes}m` : "—"}</td>
                    <td className="num">{hm(d.overtime_approved_minutes)}</td>
                    {payCell(d.work_date)}
                  </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Total · {days.filter((d) => d.status === "present" || d.status === "incomplete").reduce((a, d) => a + (d.half_day ? 0.5 : 1), 0)} days worked</td>
                  <td className="col-shift" />
                  <td className="num">{sumDays("late_minutes") ? `${sumDays("late_minutes")}m` : "—"}</td>
                  <td className="num">{sumDays("undertime_minutes") ? `${sumDays("undertime_minutes")}m` : "—"}</td>
                  <td className="num">{hm(sumDays("overtime_approved_minutes"))}</td>
                  <td className="num">{peso(n("gross_pay"))}</td>
                </tr>
              </tfoot>
            </table>
            </ShiftColumn>
          )}
          {days.length > 0 && !dayPay && <p className="muted small-note no-print">Recompute this payroll to see the gross pay for each day.</p>}
        </section>
        <div className="sign"><div>Received by</div><div>Date</div></div>
      </article>
    </>
  );
}
