import type { TimeRecordDay } from "@/lib/time-record";
import { punchSourceLabel } from "@/lib/time-record";
import { fmtTime } from "../../format";

export const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** One employee's days: Date, Punches, Count, First punch, Last punch. Used inline and on the printable page. */
export function TimeRecordTable({ days, className }: { days: TimeRecordDay[]; className?: string }) {
  return (
    <table className={className}>
      <thead><tr><th>Date</th><th>Punches</th><th className="num">Count</th><th>First punch</th><th>Last punch</th></tr></thead>
      <tbody>
        {days.length === 0 && <tr><td colSpan={5} className="muted">No punches in these dates.</td></tr>}
        {days.map((r) => (
          <tr key={r.date}>
            <td>{fmtDay(r.date)}</td>
            <td className="punches">
              {r.punches.map((x, i) => {
                const note = [punchSourceLabel(x.source, x.method), x.direction && (x.direction === "in" ? "time in" : "time out"), x.place && `at ${x.place}`].filter(Boolean).join(", ");
                return (
                  <span key={i}>
                    {i > 0 && ", "}
                    <span className="punch">{fmtTime(x.at)}{note && <span className="muted"> ({note})</span>}</span>
                  </span>
                );
              })}
              {r.repeats > 0 && <div className="muted no-print">{r.repeats} repeat {r.repeats === 1 ? "tap" : "taps"} not shown</div>}
            </td>
            <td className="num">{r.punches.length}</td>
            <td>{r.firstPunch ? fmtTime(r.firstPunch) : <span className="muted">No time in</span>}</td>
            <td>{r.lastPunch ? fmtTime(r.lastPunch) : <span className="muted">{r.firstPunch ? "Only one punch" : "—"}</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
