import type { TimeRecordDay, TimeRecordShift } from "@/lib/time-record";
import { punchSourceLabel } from "@/lib/time-record";
import { manilaDate } from "@/lib/attendance";
import { fmtTime, time12 } from "../../format";
import { addDays } from "@/lib/work-day";
import { hm } from "@/lib/reports";
import { correctPunch } from "./actions";

export const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });

/** A punch's time; a punch on another calendar date than the work day (after midnight on an overnight shift) also shows its date. */
export function PunchTime({ at, day }: { at: Date; day: string }) {
  const cal = manilaDate(at);
  return <>{fmtTime(at)}{cal !== day && <span className="muted"> {shortDay(cal)}</span>}</>;
}

/** The day's shift: name and times ("Night 6:00 PM–4:00 AM"), "Rest day" (or dayOffLabel) or "No shift". */
export function ShiftCell({ shift, dayOffLabel = "Rest day" }: { shift: TimeRecordShift; dayOffLabel?: string }) {
  if (!shift) return <span className="muted">No shift</span>;
  if ("dayOff" in shift) return <span className="muted">{dayOffLabel}</span>;
  return <>{shift.name && <b className="shift-name">{shift.name} </b>}<span className="shift-time">{time12(shift.start)}–{time12(shift.end)}</span></>;
}

type Fix = { fix: string; label: string };

/**
 * "Fix" menu under one punch (not printed): make it the day's time in or time out, clear that mark, or move it to the
 * work day before or after (a punch stays within a day of its own date). Each choice is its own form, because a server
 * action form does not send which button was clicked.
 */
/** What the signed-in account may do on Time Record, and the page to come back to. */
export type FixRights = { back: string; correct: boolean; delete: boolean };

function FixForm({ id, day, back, fix, label, danger }: { id: string; day: string; back: string; fix: string; label: string; danger?: boolean }) {
  return (
    <form action={correctPunch}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="fix" value={fix} />
      <button type="submit" className={`${danger ? "danger" : "secondary"} small-btn`}>{label}</button>
    </form>
  );
}

function PunchFix({ punch, day, rights }: { punch: TimeRecordDay["punches"][number]; day: string; rights: FixRights }) {
  const cal = manilaDate(punch.at);
  const fixes: Fix[] = !rights.correct ? [] : [
    ...(punch.direction !== "in" ? [{ fix: "in", label: "Make it the time in" }] : []),
    ...(punch.direction !== "out" ? [{ fix: "out", label: "Make it the time out" }] : []),
    ...(punch.direction ? [{ fix: "unmark", label: "Clear time in / out mark" }] : []),
    ...(addDays(day, -1) >= addDays(cal, -1) ? [{ fix: "prev", label: `Move to ${shortDay(addDays(day, -1))} (day before)` }] : []),
    ...(addDays(day, 1) <= addDays(cal, 1) ? [{ fix: "next", label: `Move to ${shortDay(addDays(day, 1))} (day after)` }] : []),
    ...(punch.moved ? [{ fix: "reset", label: "Back to its automatic day" }] : []),
  ];
  if (fixes.length === 0 && !rights.delete) return null;
  return (
    <details className="punch-fix no-print">
      <summary title="Correct this punch">Fix</summary>
      <div className="punch-fix-menu">
        {fixes.map((f) => <FixForm key={f.fix} id={punch.id} day={day} back={rights.back} fix={f.fix} label={f.label} />)}
        {rights.delete && <FixForm id={punch.id} day={day} back={rights.back} fix="delete" label="Delete this punch" danger />}
      </div>
    </details>
  );
}

/**
 * One employee's days: Date, Punches, Count, First punch, Last punch, Hours, Shift, with the total hours below. Used inline and on the printable page.
 * With fix (the page's address and the account's rights) each punch gets a Fix menu to correct or delete it, and
 * deleted punches are listed struck through with Restore. Without it (printing), deleted punches are not shown.
 */
export function TimeRecordTable({ days, className, fix }: { days: TimeRecordDay[]; className?: string; fix?: FixRights }) {
  return (
    <table className={className}>
      <thead><tr><th>Date</th><th>Punches</th><th className="num">Count</th><th>First punch</th><th>Last punch</th><th className="num">Hours</th><th>Shift</th></tr></thead>
      <tbody>
        {days.length === 0 && <tr><td colSpan={7} className="muted">No punches in these dates.</td></tr>}
        {days.map((r) => (
          <tr key={r.date}>
            <td>{fmtDay(r.date)}</td>
            <td className="punches">
              {r.punches.map((x, i) => {
                const note = [
                  punchSourceLabel(x.source, x.method), x.direction && (x.direction === "in" ? "time in" : "time out"),
                  x.moved && `moved here${x.correctedBy ? ` by ${x.correctedBy}` : ""}`, x.place && `at ${x.place}`,
                ].filter(Boolean).join(", ");
                return (
                  <span key={i}>
                    <span className="punch">{i > 0 && ", "}<PunchTime at={x.at} day={r.date} />{note && <span className="muted"> ({note})</span>}</span>
                    {fix && <PunchFix punch={x} day={r.date} rights={fix} />}
                  </span>
                );
              })}
              {fix && r.deleted.map((x) => (
                <div key={x.id} className="punch-deleted no-print">
                  <s><PunchTime at={x.at} day={r.date} /></s> <span className="muted">(deleted{x.deletedBy ? ` by ${x.deletedBy}` : ""})</span>
                  {fix.delete && <FixForm id={x.id} day={r.date} back={fix.back} fix="restore" label="Restore" />}
                </div>
              ))}
              {r.repeats > 0 && <div className="muted no-print">{r.repeats} repeat {r.repeats === 1 ? "tap" : "taps"} not shown</div>}
            </td>
            <td className="num">{r.punches.length}</td>
            <td>{r.firstPunch ? <PunchTime at={r.firstPunch} day={r.date} /> : <span className="muted">No time in</span>}</td>
            <td>{r.lastPunch ? <PunchTime at={r.lastPunch} day={r.date} /> : r.firstPunch ? <span className="one-punch">Only one punch</span> : <span className="muted">—</span>}</td>
            <td className="num">{hm(r.regularMinutes)}</td>
            <td className="shift"><ShiftCell shift={r.shift} /></td>
          </tr>
        ))}
      </tbody>
      {days.length > 0 && (
        <tfoot><tr><td colSpan={5}>Total hours</td><td className="num">{hm(days.reduce((a, d) => a + d.regularMinutes, 0))}</td><td /></tr></tfoot>
      )}
    </table>
  );
}
