import Link from "next/link";
import { sql } from "@/lib/db";
import { REPEAT_PUNCH_MINUTES } from "@/lib/attendance";
import { loadPayGroups } from "@/lib/pay-groups";
import { loadTimeRecord, TIME_RECORD_MAX_DAYS } from "@/lib/time-record";
import { TableSearch } from "../../table-search";
import { cutoffs, readParams } from "../../reports/undertime-overtime/params";
import { TimeRecordTable } from "./day-rows";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { looksLikeProblem } from "@/lib/notice";

export const dynamic = "force-dynamic";

/** Payroll → Time Record: employees with punches in the chosen dates; expand one for their days, or View / Print. */
export default async function TimeRecord({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // Pay group: its cut-off days drive "This cutoff" / "Previous cutoff", and only its employees are listed.
  const groups = await loadPayGroups();
  const group = groups.find((x) => x.id === sp.group);
  const rules = (group ?? groups[0]).rules;
  const p = readParams(sp, rules);
  const tooLong = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000) + 1 > TIME_RECORD_MAX_DAYS;
  const stores = await sql<{ id: string; name: string }[]>`select id::text, name from stores where active order by name`;
  const emps = tooLong ? [] : await loadTimeRecord({ from: p.from, to: p.to, storeId: p.store || undefined, payGroupId: group?.id });

  const me = await currentAccount();
  const [mayFix, mayDelete] = await Promise.all([can(me, "timeRecord.correct"), can(me, "timeRecord.delete")]);
  const { cur, prev } = cutoffs(rules);
  const qs = (o: Partial<Record<string, string>> = {}) => new URLSearchParams({ from: p.from, to: p.to, ...(p.store ? { store: p.store } : {}), ...(group ? { group: group.id } : {}), ...o }).toString();

  return (
    <>
      <p className="muted">
        Every punch from the biometric devices (and the kiosk or staff entries), including the punches in the middle of a shift.
        Punches {REPEAT_PUNCH_MINUTES} minutes or less after the one before are treated as repeat taps and not shown.
        Payroll uses only the first punch as time in and the last punch as time out. A shift that crosses midnight (for example 7 PM to 5 AM) is listed on the date it starts, the same day payroll pays it on.
      </p>
      {sp.msg && <p className={`notice no-print ${looksLikeProblem(sp.msg) ? "error" : "success"}`}>{sp.msg}</p>}
      {(mayFix || mayDelete) && (
        <p className="muted small-note no-print">
          A punch read on the wrong day or as the wrong one (for example a straight duty&apos;s 4 AM time out listed as the next day&apos;s time in):
          open the employee, click <b>Fix</b> beside the punch, and move it to the day before or make it the time out{mayDelete ? ", or delete a wrong punch (it can be restored)" : ""}. Then recompute the draft payroll.
        </p>
      )}
      <form className="toolbar no-print" key={qs()}>
        <label>From<input type="date" name="from" defaultValue={p.from} required /></label>
        <label>To<input type="date" name="to" defaultValue={p.to} required /></label>
        <label>Store
          <select name="store" defaultValue={p.store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {groups.length > 1 && (
          <label>Pay group
            <select name="group" defaultValue={group?.id ?? ""}>
              <option value="">All pay groups</option>
              {groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
        <button type="submit">Show</button>
        <Link className="button-secondary" href={`?${qs({ from: cur.start, to: cur.end })}`}>This cutoff</Link>
        <Link className="button-secondary" href={`?${qs({ from: prev.start, to: prev.end })}`}>Previous cutoff</Link>
      </form>
      {tooLong ? <p className="notice error">Choose a range of {TIME_RECORD_MAX_DAYS} days or less.</p> : (
        <>
          {emps.length > 0 && <TableSearch key={qs()} tableId="time-record" placeholder="Search employee name or ID" />}
          <div className="table-wrap">
            <table id="time-record">
              <thead><tr><th>Employee</th><th>Store</th><th className="num">Days with punches</th></tr></thead>
              <tbody>
                {emps.length === 0 && <tr><td colSpan={3} className="muted">No punches in this range.</td></tr>}
                {emps.map((e) => (
                  <tr key={e.id} data-search={`${e.name} ${e.employeeNo} ${e.store}`.toLowerCase()}>
                    <td>
                      <details open={sp.open === e.id}>
                        <summary><b>{e.name}</b> <span className="muted">{e.employeeNo}</span>{!e.active && <span className="chip">Resigned</span>}
                          <div className="no-print view-link"><Link className="link small-note" href={`/payroll/time-record/${e.id}?${qs()}`}>View / Print</Link></div>
                        </summary>
                        <TimeRecordTable days={e.days} className="days-detail" fix={mayFix || mayDelete ? { back: `/payroll/time-record?${qs({ open: e.id })}`, correct: mayFix, delete: mayDelete } : undefined} />
                      </details>
                    </td>
                    <td>{e.store}</td>
                    <td className="num">{e.days.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
