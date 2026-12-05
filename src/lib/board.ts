// Live "who is on duty" status for the dashboard. Pure logic; data comes from src/lib/queries.ts.
import { manilaDate, matchShift, punchesForShift, shiftBounds, type Shift } from "./attendance";

export type LiveStatus = "on_duty" | "clocked_out" | "late_not_in" | "absent" | "scheduled" | "day_off";

export interface BoardEmployee {
  id: string;
  name: string;
  storeId: string;
  shift: Shift | null; // default shift; null = no fixed shift
  restDays: number[]; // default rest days, 0 = Sunday
  /** Roster entries by date: a shift, or null for a scheduled day off. Overrides the defaults. */
  schedule?: Record<string, Shift | null>;
  punches: Date[];
  /** Shifts to match punches against when "Switch to the matching shift" is on (empty = off). */
  autoShifts?: Shift[];
}

export interface BoardRow {
  id: string;
  name: string;
  storeId: string;
  status: LiveStatus;
  businessDate: string;
  shiftLabel: string;
  shiftName: string | null;
  timeIn: Date | null;
  timeOut: Date | null;
  lateMinutes: number;
  /** Set when today's punches came from another store's device (working at that store). */
  atStoreId?: string;
}

const MIN = 60_000;

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The shift an employee works on a date: roster entry first, then default shift unless it's a rest day. */
export function shiftOn(e: Pick<BoardEmployee, "shift" | "restDays" | "schedule">, date: string): Shift | null {
  if (e.schedule && date in e.schedule) return e.schedule[date];
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return e.restDays.includes(dow) ? null : e.shift;
}

export function liveStatus(e: BoardEmployee, now: Date, graceMinutes = 15): BoardRow {
  const today = manilaDate(now);
  const base = { id: e.id, name: e.name, storeId: e.storeId, timeIn: null, timeOut: null, lateMinutes: 0 };

  // An overnight shift that started yesterday may still be running.
  let date = today;
  let shift = shiftOn(e, today);
  const y = addDays(today, -1);
  const ys = shiftOn(e, y);
  if (ys && ys.end <= ys.start) {
    const yb = shiftBounds(y, ys);
    if (now.getTime() <= yb.end.getTime() + 8 * 60 * MIN && punchesForShift(y, ys, e.punches).length > 0) {
      date = y;
      shift = ys;
    }
  }
  if (!shift) {
    const offLabel = e.shift || e.schedule?.[date] === null ? "Day off" : "No shift";
    // Someone with no shift (or on a day off) who clocked in today is still at work: count them.
    const ps = e.punches.filter((p) => p <= now && manilaDate(p) === today).sort((a, b) => a.getTime() - b.getTime());
    if (ps.length === 0) return { ...base, shiftName: null, status: "day_off", businessDate: date, shiftLabel: offLabel };
    const onDuty = ps.length % 2 === 1;
    return { ...base, shiftName: null, status: onDuty ? "on_duty" : "clocked_out", businessDate: today, shiftLabel: offLabel, timeIn: ps[0], timeOut: onDuty ? null : ps[ps.length - 1] };
  }
  if (e.autoShifts?.length) shift = matchShift(date, shift, e.autoShifts, e.punches.filter((p) => p <= now)).shift;
  const label = `${shift.start}–${shift.end}`;
  const shiftName = shift.name ?? null;

  const { start, end } = shiftBounds(date, shift);
  const ps = punchesForShift(date, shift, e.punches.filter((p) => p <= now)).sort((a, b) => a.getTime() - b.getTime());
  if (ps.length === 0) {
    const late = Math.floor((now.getTime() - start.getTime()) / MIN);
    if (now > end) return { ...base, shiftName, status: "absent", businessDate: date, shiftLabel: label };
    return { ...base, shiftName, status: late > graceMinutes ? "late_not_in" : "scheduled", businessDate: date, shiftLabel: label };
  }
  const timeIn = ps[0];
  const lateRaw = Math.max(0, Math.floor((timeIn.getTime() - start.getTime()) / MIN));
  const lateMinutes = lateRaw > graceMinutes ? lateRaw : 0;
  const onDuty = ps.length % 2 === 1; // in, (break out, break in,) ... out
  return {
    ...base,
    status: onDuty ? "on_duty" : "clocked_out",
    businessDate: date,
    shiftLabel: label,
    shiftName,
    timeIn,
    timeOut: onDuty ? null : ps[ps.length - 1],
    lateMinutes,
  };
}
