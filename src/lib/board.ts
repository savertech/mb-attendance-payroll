// Live "who is on duty" status for the dashboard. Pure logic; data comes from src/lib/queries.ts.
import { dropRepeatPunches, halfDayStart, manilaDate, matchShift, pickInOut, punchesForShift, shiftBounds, type PunchMarks, type Shift } from "./attendance";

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
  /** Staff entries marked time in / time out (Manual Time Entry), by punch time in ms. */
  marks?: PunchMarks;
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
  /** Today falls under the half-day rule (ticked shift, time in past the late limit). */
  halfDay?: boolean;
  /** Set when today's punches came from another store's device (working at that store). */
  atStoreId?: string;
}

const MIN = 60_000;

/** Time in / out and whether still at work from sorted punches. A marked time out ends the day; otherwise odd = on duty. */
function dutyFrom(ps: Date[], marks?: PunchMarks) {
  const { timeIn, timeOut } = pickInOut(ps, marks);
  const mark = (p: Date | null) => (p ? marks?.get(p.getTime()) : undefined);
  const onDuty = mark(timeOut) === "out" ? false : mark(ps[ps.length - 1]) === "in" ? true : ps.length % 2 === 1;
  return { timeIn, timeOut: onDuty ? null : timeOut, onDuty };
}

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
  let punches = e.punches;
  const y = addDays(today, -1);
  const ys = shiftOn(e, y);
  if (ys && ys.end <= ys.start) {
    const yb = shiftBounds(y, ys);
    const yPunches = punchesForShift(y, ys, e.punches, e.marks);
    if (now.getTime() <= yb.end.getTime() + 8 * 60 * MIN && yPunches.length > 0) {
      date = y;
      shift = ys;
    } else if (yPunches.length > 0) {
      // Yesterday's overnight shift is over: its after-midnight time out belongs to yesterday, not to a new day today.
      const from = yb.start.getTime() - 4 * 60 * MIN, to = yb.end.getTime() + 8 * 60 * MIN;
      punches = e.punches.filter((p) => p.getTime() < from || p.getTime() > to);
    }
  }
  if (!shift) {
    const offLabel = e.shift || e.schedule?.[date] === null ? "Day off" : "No shift";
    // Someone with no shift (or on a day off) who clocked in today is still at work: count them.
    const ps = dropRepeatPunches(punches.filter((p) => p <= now && manilaDate(p) === today), undefined, e.marks);
    if (ps.length === 0) return { ...base, shiftName: null, status: "day_off", businessDate: date, shiftLabel: offLabel };
    const { timeIn, timeOut, onDuty } = dutyFrom(ps, e.marks);
    return { ...base, shiftName: null, status: onDuty ? "on_duty" : "clocked_out", businessDate: today, shiftLabel: offLabel, timeIn, timeOut };
  }
  if (e.autoShifts?.length) shift = matchShift(date, shift, e.autoShifts, punches.filter((p) => p <= now), e.marks).shift;
  const label = `${shift.start}–${shift.end}`;
  const shiftName = shift.name ?? null;

  const { start, end } = shiftBounds(date, shift);
  const ps = punchesForShift(date, shift, punches.filter((p) => p <= now), e.marks).sort((a, b) => a.getTime() - b.getTime());
  if (ps.length === 0) {
    const late = Math.floor((now.getTime() - start.getTime()) / MIN);
    if (now > end) return { ...base, shiftName, status: "absent", businessDate: date, shiftLabel: label };
    return { ...base, shiftName, status: late > graceMinutes ? "late_not_in" : "scheduled", businessDate: date, shiftLabel: label };
  }
  // in, (break out, break in,) ... out; a marked time in / time out wins over the order.
  const { timeIn, timeOut, onDuty } = dutyFrom(ps, e.marks);
  // Half-day rule: very late = half day, late counted from the half-day time in (e.g. 1 PM).
  const hs = halfDayStart(date, shift, timeIn);
  const dayStart = hs ?? start;
  const lateRaw = timeIn ? Math.max(0, Math.floor((timeIn.getTime() - dayStart.getTime()) / MIN)) : 0;
  const lateMinutes = lateRaw > graceMinutes ? lateRaw : 0;
  return {
    ...base,
    status: onDuty ? "on_duty" : "clocked_out",
    businessDate: date,
    shiftLabel: label,
    shiftName,
    timeIn,
    timeOut,
    lateMinutes,
    ...(hs ? { halfDay: true } : {}),
  };
}
