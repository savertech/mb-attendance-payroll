import type { TimeRecordDay } from "@/lib/time-record";
import { PUNCH_SOURCE } from "@/lib/time-record";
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
            <td>
              {r.punches.map((x, i) => (
                <span key={i}>
                  {i > 0 && ", "}
                  {fmtTime(x.at)}
                  {(PUNCH_SOURCE[x.source] || x.place) && <span className="muted"> ({[PUNCH_SOURCE[x.source], x.place && `at ${x.place}`].filter(Boolean).join(", ")})</span>}
                </span>
              ))}
              {r.repeats > 0 && <div className="muted no-print">{r.repeats} repeat {r.repeats === 1 ? "tap" : "taps"} not shown</div>}
            </td>
            <td className="num">{r.punches.length}</td>
            <td>{fmtTime(r.punches[0].at)}</td>
            <td>{r.punches.length > 1 ? fmtTime(r.punches[r.punches.length - 1].at) : <span className="muted">Only one punch</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
