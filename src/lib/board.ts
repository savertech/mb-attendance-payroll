// Live "who is on duty" status for the dashboard. Pure logic; data comes from src/lib/queries.ts.
import { chosenDays, workDateOf } from "./work-day";
import type { PunchDays } from "./punch-corrections";
import { dropRepeatPunches, halfDayEnd, halfDayStart, manilaDate, matchShift, pickInOut, punchesForShift, shiftBounds, type PunchMarks, type Shift } from "./attendance";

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
  /** Punches moved to another work day on Payroll → Time Record, by punch time in ms. */
  days?: PunchDays;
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
/** How long a day with no shift can stay open (clocked in, no time out) before it is treated as a missed time out. */
const OPEN_DAY_HOURS = 16;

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

  // Yesterday's work may still be running past midnight, or may have ended with a time out after midnight.
  let date = today;
  let shift = shiftOn(e, today);
  const y = addDays(today, -1);
  // Punches staff moved to another work day (Payroll → Time Record) count only on that day; ones moved to a day
  // before yesterday are left out here.
  const chosen = chosenDays(e.punches, e.days);
  const keepFor = (d: string) => new Set([...chosen].filter(([, v]) => v === d).map(([k]) => k));
  const past = e.punches.filter((p) => p <= now && (!chosen.has(p.getTime()) || chosen.get(p.getTime())! >= y));
  let punches = past;
  const ys = shiftOn(e, y);
  if (ys) {
    const yb = shiftBounds(y, ys);
    const from = yb.start.getTime() - 4 * 60 * MIN, to = yb.end.getTime() + 8 * 60 * MIN;
    // Only punches whose work day is yesterday (work-day.ts): an early time in for today's shift that falls inside
    // yesterday's window (e.g. 8:24 AM after a 3 PM–1 AM shift) belongs to today, the same as Time Record and payroll.
    const ofYesterday = (p: Date) => (chosen.get(p.getTime()) ?? workDateOf(p, (d) => shiftOn(e, d))) === y;
    const yPunches = punchesForShift(y, ys, past.filter(ofYesterday), e.marks, keepFor(y));
    const overnight = ys.end <= ys.start;
    // An overnight shift stays on the board until 8 hours after it ends; any other shift only while still clocked in.
    if (yPunches.length > 0 && now.getTime() <= to && (overnight || dutyFrom(yPunches, e.marks).onDuty)) {
      date = y;
      shift = ys;
    } else if (yPunches.length > 0) {
      // Yesterday's shift is over: its after-midnight time out belongs to yesterday, not to a new day today.
      punches = past.filter((p) => chosen.has(p.getTime()) ? chosen.get(p.getTime()) !== y : p.getTime() < from || p.getTime() > to || !ofYesterday(p));
    }
  } else {
    // No shift yesterday: someone who clocked in yesterday and hasn't clocked out is still at work after midnight,
    // and their first punch after midnight (within 16 hours of the time in) is that time out, not a new day.
    // Leave out the after-midnight time out of the day before's shift (e.g. an overnight shift ending 4 AM yesterday).
    const yy = addDays(today, -2);
    const yys = shiftOn(e, yy);
    const yyEnd = yys ? shiftBounds(yy, yys).end.getTime() + 8 * 60 * MIN : -Infinity;
    const yp = dropRepeatPunches(past.filter((p) => manilaDate(p) === y && p.getTime() > yyEnd), undefined, e.marks);
    if (yp.length > 0 && dutyFrom(yp, e.marks).onDuty) {
      const timeIn = dutyFrom(yp, e.marks).timeIn ?? yp[0];
      const until = timeIn.getTime() + OPEN_DAY_HOURS * 60 * MIN;
      const inSession = (p: Date) => (manilaDate(p) === y && p.getTime() > yyEnd) || (manilaDate(p) === today && p.getTime() <= until);
      const session = dropRepeatPunches(past.filter(inSession), undefined, e.marks);
      const d = dutyFrom(session, e.marks);
      if (now.getTime() <= until && (d.onDuty || !shift)) {
        const rest = past.filter((p) => manilaDate(p) === today && !inSession(p));
        if (d.onDuty || rest.length === 0) {
          const label = e.shift || e.schedule?.[y] === null ? "Day off" : "No shift";
          return { ...base, shiftName: null, status: d.onDuty ? "on_duty" : "clocked_out", businessDate: y, shiftLabel: label, timeIn: d.timeIn, timeOut: d.timeOut };
        }
      }
      if (!d.onDuty) punches = past.filter((p) => !inSession(p));
    }
  }
  // A punch moved to another work day than the one shown here doesn't count on it.
  punches = punches.filter((p) => !chosen.has(p.getTime()) || chosen.get(p.getTime()) === date);
  if (!shift) {
    const offLabel = e.shift || e.schedule?.[date] === null ? "Day off" : "No shift";
    // Someone with no shift (or on a day off) who clocked in today is still at work: count them.
    const ps = dropRepeatPunches(punches.filter((p) => p <= now && manilaDate(p) === today), undefined, e.marks);
    if (ps.length === 0) return { ...base, shiftName: null, status: "day_off", businessDate: date, shiftLabel: offLabel };
    const { timeIn, timeOut, onDuty } = dutyFrom(ps, e.marks);
    return { ...base, shiftName: null, status: onDuty ? "on_duty" : "clocked_out", businessDate: today, shiftLabel: offLabel, timeIn, timeOut };
  }
  if (e.autoShifts?.length) shift = matchShift(date, shift, e.autoShifts, punches, e.marks).shift;
  const label = `${shift.start}–${shift.end}`;
  const shiftName = shift.name ?? null;

  const { start, end } = shiftBounds(date, shift);
  const ps = punchesForShift(date, shift, punches, e.marks, keepFor(date)).sort((a, b) => a.getTime() - b.getTime());
  if (ps.length === 0) {
    const late = Math.floor((now.getTime() - start.getTime()) / MIN);
    if (now > end) return { ...base, shiftName, status: "absent", businessDate: date, shiftLabel: label };
    return { ...base, shiftName, status: late > graceMinutes ? "late_not_in" : "scheduled", businessDate: date, shiftLabel: label };
  }
  // in, (break out, break in,) ... out; a marked time in / time out wins over the order.
  const { timeIn, timeOut, onDuty } = dutyFrom(ps, e.marks);
  // Half-day rule: very late = half day, late counted from the half-day time in (e.g. 1 PM).
  const hs = halfDayStart(date, shift, timeIn);
  // Rule 2: clocked out more than N minutes before the shift end = half day (only once they have clocked out).
  const he = !hs && !onDuty ? halfDayEnd(date, shift, timeOut) : null;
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
    ...(hs || he ? { halfDay: true } : {}),
  };
}
