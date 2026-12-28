// "On-Duty Per Day" report: who clocked in on each work day, from raw punches. A shift that crosses midnight counts on
// the date it starts (pass workDate, see work-day.ts); without it punches are grouped by Manila date.
import { dropRepeatPunches, manilaDate } from "./attendance";

export interface PunchRow { employeeId: string; name: string; employeeNo: string; store: string; punchedAt: Date }
export interface OnDutyEntry { employeeId: string; name: string; employeeNo: string; store: string; timeIn: Date; timeOut: Date | null; punches: number; workedMinutes: number; stillIn: boolean }
export interface OnDutyDay { date: string; entries: OnDutyEntry[] }

const H = 3_600_000;

/** Group punches by work day (default: Manila date) and employee. Days come newest first; entries sorted by store, then name. */
export function onDutyByDay(rows: PunchRow[], now = new Date(), workDate: (r: PunchRow) => string = (r) => manilaDate(r.punchedAt)): OnDutyDay[] {
  const today = manilaDate(now);
  const yesterday = manilaDate(new Date(now.getTime() - 24 * H));
  const byDay = new Map<string, Map<string, PunchRow[]>>();
  for (const r of rows) {
    const d = workDate(r);
    const emps = byDay.get(d) ?? byDay.set(d, new Map()).get(d)!;
    (emps.get(r.employeeId) ?? emps.set(r.employeeId, []).get(r.employeeId)!).push(r);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, emps]) => ({
      date,
      entries: [...emps.values()]
        .map((ps) => {
          const ts = dropRepeatPunches(ps.map((p) => p.punchedAt));
          let worked = 0;
          for (let i = 0; i + 1 < ts.length; i += 2) worked += Math.floor((ts[i + 1].getTime() - ts[i].getTime()) / 60_000);
          const odd = ts.length % 2 === 1;
          const p = ps[0];
          return {
            employeeId: p.employeeId, name: p.name, employeeNo: p.employeeNo, store: p.store,
            timeIn: ts[0], timeOut: ts.length > 1 ? ts[ts.length - 1] : null,
            punches: ts.length, workedMinutes: worked, // Yesterday's shift that crossed midnight is still running if the time in was under 12 hours ago.
            stillIn: odd && (date === today || (date === yesterday && now.getTime() - ts[ts.length - 1].getTime() < 12 * H)),
          };
        })
        .sort((a, b) => a.store.localeCompare(b.store) || a.name.localeCompare(b.name)),
    }));
}
