import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { manilaDate } from "@/lib/attendance";
import { loadCutoffRules } from "@/lib/cutoff-settings";
import { EMPLOYEE_PAY_GROUP, ensurePayGroups } from "@/lib/pay-groups";
import { loadTimeRecord, TIME_RECORD_MAX_DAYS } from "@/lib/time-record";
import { PrintButton } from "../../[id]/payslip/[employeeId]/print-button";
import { readParams } from "../../../reports/undertime-overtime/params";
import { TimeRecordTable } from "../day-rows";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { looksLikeProblem } from "@/lib/notice";

export const dynamic = "force-dynamic";

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One employee's time record for the chosen dates. Printable. */
export default async function TimeRecordPrint({ params, searchParams }: {
  params: Promise<{ employeeId: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { employeeId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(employeeId)) notFound();
  const sp = await searchParams;
  await ensurePayGroups();
  const [emp] = await sql<{ name: string; employee_no: string; store: string; active: boolean; hired_on: string | null; pay_group_id: string }[]>`
    select e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, e.active, e.hired_on::text,
           ${sql.unsafe(EMPLOYEE_PAY_GROUP.replaceAll("st.", "s."))} as pay_group_id
    from employees e join stores s on s.id = e.store_id where e.id = ${employeeId}`;
  if (!emp) notFound();
  // Default dates: the current cut-off of the employee's pay group.
  const p = readParams(sp, await loadCutoffRules(emp.pay_group_id));
  const tooLong = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000) + 1 > TIME_RECORD_MAX_DAYS;
  const [rec] = tooLong ? [] : await loadTimeRecord({ from: p.from, to: p.to, employeeId });
  const days = rec?.days ?? [];
  const back = new URLSearchParams({ from: p.from, to: p.to, ...(p.store ? { store: p.store } : {}), ...(sp.group ? { group: sp.group } : {}) }).toString();
  const me = await currentAccount();
  const [mayFix, mayDelete] = await Promise.all([can(me, "timeRecord.correct"), can(me, "timeRecord.delete")]);
  const punches = days.reduce((a, d) => a + d.punches.length, 0);

  return (
    <>
      <div className="no-print toolbar">
        <Link href={`/payroll/time-record?${back}`} className="muted">← Time Record</Link>
        <PrintButton />
      </div>
      {sp.msg && <p className={`notice no-print ${looksLikeProblem(sp.msg) ? "error" : "success"}`}>{sp.msg}</p>}
      <article className="payslip">
        <header>
          <div><b>TIME RECORD</b><div className="muted">{emp.store}</div></div>
          <div className="right"><div>{fmt(p.from)} – {fmt(p.to)}</div><div className="muted">Printed {fmt(manilaDate(new Date()))}</div></div>
        </header>
        <div className="who">
          <div><span className="muted">Employee</span><b>{emp.name}</b></div>
          <div><span className="muted">ID</span><b>{emp.employee_no}</b></div>
          <div><span className="muted">Status</span><b>{emp.active ? "Active" : "Resigned"}</b></div>
          {emp.hired_on && <div><span className="muted">Date hired</span><b>{fmt(emp.hired_on)}</b></div>}
        </div>
        <section className="time-record">
          {tooLong ? <p className="notice error">Choose a range of {TIME_RECORD_MAX_DAYS} days or less.</p> : <TimeRecordTable days={days} fix={mayFix || mayDelete ? { back: `/payroll/time-record/${employeeId}?${back}`, correct: mayFix, delete: mayDelete } : undefined} />}
        </section>
        <p className="muted small-note">
          {days.length} {days.length === 1 ? "day" : "days"} with punches, {punches} {punches === 1 ? "punch" : "punches"}.
          Repeat taps 3 minutes or less apart are not shown. Payroll uses the first punch as time in and the last as time out. A shift that crosses midnight is listed on the date it starts. Shift is the one payroll uses: the Schedule, else the employee's regular shift. Hours are the paid hours of that shift, less its break, late and undertime; overtime is not included.
        </p>
      </article>
    </>
  );
}
