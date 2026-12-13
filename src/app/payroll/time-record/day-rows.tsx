import type { TimeRecordDay, TimeRecordShift } from "@/lib/time-record";
import { punchSourceLabel } from "@/lib/time-record";
import { manilaDate } from "@/lib/attendance";
import { fmtTime, time12 } from "../../format";

export const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });

/** A punch's time; a punch on another calendar date than the work day (after midnight on an overnight shift) also shows its date. */
export function PunchTime({ at, day }: { at: Date; day: string }) {
  const cal = manilaDate(at);
  return <>{fmtTime(at)}{cal !== day && <span className="muted"> {shortDay(cal)}</span>}</>;
}

/** The day's shift: name and times ("Night 6:00 PM–4:00 AM"), "Rest day" or "No shift". */
function ShiftCell({ shift }: { shift: TimeRecordShift }) {
  if (!shift) return <span className="muted">No shift</span>;
  if ("dayOff" in shift) return <span className="muted">Rest day</span>;
  return <>{shift.name && <b className="shift-name">{shift.name} </b>}<span className="shift-time">{time12(shift.start)}–{time12(shift.end)}</span></>;
}

/** One employee's days: Date, Punches, Count, First punch, Last punch, Shift. Used inline and on the printable page. */
export function TimeRecordTable({ days, className }: { days: TimeRecordDay[]; className?: string }) {
  return (
    <table className={className}>
      <thead><tr><th>Date</th><th>Punches</th><th className="num">Count</th><th>First punch</th><th>Last punch</th><th>Shift</th></tr></thead>
      <tbody>
        {days.length === 0 && <tr><td colSpan={6} className="muted">No punches in these dates.</td></tr>}
        {days.map((r) => (
          <tr key={r.date}>
            <td>{fmtDay(r.date)}</td>
            <td className="punches">
              {r.punches.map((x, i) => {
                const note = [punchSourceLabel(x.source, x.method), x.direction && (x.direction === "in" ? "time in" : "time out"), x.place && `at ${x.place}`].filter(Boolean).join(", ");
                return (
                  <span key={i}>
                    {i > 0 && ", "}
                    <span className="punch"><PunchTime at={x.at} day={r.date} />{note && <span className="muted"> ({note})</span>}</span>
                  </span>
                );
              })}
              {r.repeats > 0 && <div className="muted no-print">{r.repeats} repeat {r.repeats === 1 ? "tap" : "taps"} not shown</div>}
            </td>
            <td className="num">{r.punches.length}</td>
            <td>{r.firstPunch ? <PunchTime at={r.firstPunch} day={r.date} /> : <span className="muted">No time in</span>}</td>
            <td>{r.lastPunch ? <PunchTime at={r.lastPunch} day={r.date} /> : r.firstPunch ? <span className="one-punch">Only one punch</span> : <span className="muted">—</span>}</td>
            <td className="shift"><ShiftCell shift={r.shift} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
