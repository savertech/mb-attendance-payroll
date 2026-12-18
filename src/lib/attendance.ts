// Daily attendance computation. All business times are Asia/Manila (UTC+8, no DST).

export const MANILA_OFFSET_MIN = 8 * 60;
const MIN = 60_000;

export interface Shift {
  start: string; // "HH:MM" local
  end: string; // "HH:MM" local; if <= start the shift ends the next day
  breakMinutes: number; // unpaid break inside the shift
  name?: string; // display name, e.g. "Opening"
  /** ₱ per night hour (10 PM-6 AM) when the shift has Night differential ticked (Settings → Stores & Shifts). None = no night differential. */
  nightDiffPerHour?: number | null;
  /** Half-day rule when the shift has it ticked (Settings → Stores & Shifts). None = no half days on this shift. */
  halfDay?: HalfDayRule | null;
}

/**
 * Half-day rule: arriving more than lateMinutes after the shift start makes it a half day that starts at timeIn ("HH:MM")
 * and ends at the shift end. Leaving more than undertimeMinutes before the shift end, but at or after timeOut ("HH:MM"),
 * makes it a half day that starts at the shift start and ends at timeOut.
 */
export interface HalfDayRule {
  lateMinutes: number;
  /** Undertime over this many minutes (time out before the shift end) = half day. Missing = undertime half day off. */
  undertimeMinutes?: number;
  timeIn: string;
  /** Undertime half-day time out: the undertime half day ends here, and only a time out at or after it counts. */
  timeOut?: string;
}

export interface AttendanceRules {
  graceMinutes: number; // late within grace is forgiven (default 15)
  minOvertimeMinutes: number; // OT shorter than this is ignored (default 30)
}

export const DEFAULT_RULES: AttendanceRules = { graceMinutes: 15, minOvertimeMinutes: 30 };

export type DayStatus = "present" | "absent" | "incomplete";

export interface DayResult {
  date: string; // business date YYYY-MM-DD (date the shift starts)
  status: DayStatus;
  timeIn: Date | null;
  timeOut: Date | null;
  scheduledMinutes: number; // paid minutes in the shift (length - break)
  regularMinutes: number; // scheduled - late - undertime
  lateMinutes: number; // 0 when within grace; otherwise counted from shift start
  undertimeMinutes: number;
  overtimeClaimableMinutes: number; // after shift end, before approval
  overtimeApprovedMinutes: number;
  nightDiffMinutes: number; // regular minutes between 22:00 and 06:00
  overtimeNightDiffMinutes: number; // approved OT minutes between 22:00 and 06:00
  /** Half day (half-day rule): late, undertime and regular minutes are counted from the half-day time in to the shift end. */
  halfDay: boolean;
}

/** Convert a Manila local date + time to a UTC Date. */
export function manilaTime(date: string, hhmm: string, addDays = 0): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d + addDays, h, mi) - MANILA_OFFSET_MIN * MIN);
}

/** Manila local date (YYYY-MM-DD) of an instant. */
export function manilaDate(t: Date): string {
  return new Date(t.getTime() + MANILA_OFFSET_MIN * MIN).toISOString().slice(0, 10);
}

export function shiftBounds(date: string, shift: Shift): { start: Date; end: Date } {
  const start = manilaTime(date, shift.start);
  let end = manilaTime(date, shift.end);
  if (end <= start) end = manilaTime(date, shift.end, 1);
  return { start, end };
}

/**
 * Punches that staff marked as a time in or a time out when adding them (Payroll → Manual Time Entry),
 * keyed by the punch time in ms. Unmarked punches (devices, kiosk, imports, older entries) are read by order.
 */
export type PunchMarks = ReadonlyMap<number, "in" | "out">;

/** Punches this many minutes or less after the last kept punch are repeats (a double tap, or a retry after "please try again"). */
export const REPEAT_PUNCH_MINUTES = 3;

/**
 * Sorted punches with repeats left out: a punch within REPEAT_PUNCH_MINUTES of the last kept punch is dropped,
 * so a double tap is one punch. The first punch of each burst is the one kept.
 */
export function dropRepeatPunches(punches: Date[], windowMinutes = REPEAT_PUNCH_MINUTES, marks?: PunchMarks): Date[] {
  const sorted = [...punches].sort((a, b) => a.getTime() - b.getTime());
  const kept: Date[] = [];
  for (const p of sorted) {
    const last = kept[kept.length - 1];
    // A time in / time out marked by staff is never dropped as a repeat.
    if (last && p.getTime() - last.getTime() <= windowMinutes * MIN && !marks?.has(p.getTime())) continue;
    kept.push(p);
  }
  return kept;
}

/**
 * Punches that belong to a shift, sorted, repeats left out: from 4h before shift start up to 8h after shift end.
 * Lets overnight shifts and late OT stay on the right business day. Punches in `keep` (moved to this day by staff on
 * Payroll → Time Record) count even outside that window.
 */
export function punchesForShift(date: string, shift: Shift, punches: Date[], marks?: PunchMarks, keep?: ReadonlySet<number>): Date[] {
  const { start, end } = shiftBounds(date, shift);
  const from = start.getTime() - 4 * 60 * MIN;
  const to = end.getTime() + 8 * 60 * MIN;
  return dropRepeatPunches(punches.filter((p) => (p.getTime() >= from && p.getTime() <= to) || keep?.has(p.getTime())), REPEAT_PUNCH_MINUTES, marks);
}

/**
 * Time in and time out from a day's sorted punches. A punch marked "in" is the day's first punch and one marked
 * "out" is the last, whatever else was recorded before or after it. Without marks: first punch in, last punch out.
 * A single unmarked punch is a time in; a single punch marked "out" is a time out with no time in.
 * Marks that contradict each other (time out before time in) are ignored and the punches are read by order.
 */
export function pickInOut(sorted: Date[], marks?: PunchMarks): { timeIn: Date | null; timeOut: Date | null } {
  const mark = (p: Date) => marks?.get(p.getTime());
  let timeIn = sorted.find((p) => mark(p) === "in") ?? null;
  let timeOut = [...sorted].reverse().find((p) => mark(p) === "out") ?? null;
  if (timeIn && timeOut && timeOut <= timeIn) return pickInOut(sorted);
  if (!timeIn) timeIn = sorted.find((p) => mark(p) !== "out" && (!timeOut || p < timeOut)) ?? null;
  if (!timeOut) timeOut = [...sorted].reverse().find((p) => mark(p) !== "in" && (!timeIn || p > timeIn)) ?? null;
  return { timeIn, timeOut };
}

const minutes = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / MIN);

/** Minutes of [a, b) that fall in the 22:00-06:00 Manila night window. */
export function nightMinutes(a: Date, b: Date): number {
  if (b <= a) return 0;
  let total = 0;
  const day = manilaDate(a);
  for (let k = -1; k <= 2; k++) {
    const ns = manilaTime(day, "22:00", k).getTime();
    const ne = manilaTime(day, "06:00", k + 1).getTime();
    const s = Math.max(ns, a.getTime());
    const e = Math.min(ne, b.getTime());
    if (e > s) total += Math.floor((e - s) / MIN);
  }
  return total;
}

/**
 * End of the half-day schedule when the undertime part of the half-day rule applies to this time out: the shift has the
 * rule ticked, the time out is more than rule.undertimeMinutes before the shift end and at or after the undertime half-day
 * time out (e.g. 12:00 PM), which must fall inside the shift. The morning half runs from the shift start to that time out.
 * Null = a normal day (leaving before the half-day time out is plain undertime).
 */
export function halfDayEnd(date: string, shift: Shift, timeOut: Date | null): Date | null {
  const rule = shift.halfDay;
  if (!rule || !timeOut || rule.undertimeMinutes == null || !rule.timeOut) return null;
  const { start, end } = shiftBounds(date, shift);
  if (minutes(timeOut, end) <= rule.undertimeMinutes) return null;
  let he = manilaTime(date, rule.timeOut);
  if (he <= start) he = manilaTime(date, rule.timeOut, 1);
  if (he >= end) return null;
  return timeOut >= he ? he : null;
}

/**
 * Start of the half-day schedule when the half-day rule applies to this time in: the shift has the rule ticked, the
 * time in is more than rule.lateMinutes after the shift start (before grace), and the half-day time in falls inside the
 * shift. Null = a normal day.
 */
export function halfDayStart(date: string, shift: Shift, timeIn: Date | null): Date | null {
  const rule = shift.halfDay;
  if (!rule || !timeIn) return null;
  const { start, end } = shiftBounds(date, shift);
  if (minutes(start, timeIn) <= rule.lateMinutes) return null;
  let hs = manilaTime(date, rule.timeIn);
  if (hs <= start) hs = manilaTime(date, rule.timeIn, 1);
  return hs < end ? hs : null;
}

export function computeDay(
  date: string,
  shift: Shift,
  punches: Date[],
  rules: AttendanceRules = DEFAULT_RULES,
  approvedOvertimeMinutes = 0,
  marks?: PunchMarks,
  keep?: ReadonlySet<number>,
): DayResult {
  const { start, end } = shiftBounds(date, shift);
  const scheduledMinutes = minutes(start, end) - shift.breakMinutes;
  const base: DayResult = {
    date,
    status: "absent",
    timeIn: null,
    timeOut: null,
    scheduledMinutes,
    regularMinutes: 0,
    lateMinutes: 0,
    undertimeMinutes: 0,
    overtimeClaimableMinutes: 0,
    overtimeApprovedMinutes: 0,
    nightDiffMinutes: 0,
    overtimeNightDiffMinutes: 0,
    halfDay: false,
  };
  const sorted = punchesForShift(date, shift, punches, marks, keep).sort((x, y) => x.getTime() - y.getTime());
  if (sorted.length === 0) return base;
  // Pay uses only the first punch (time in) and the last (time out); punches in between are not read as breaks.
  // Staff entries marked time in / time out decide which is which (pickInOut).
  const { timeIn, timeOut } = pickInOut(sorted, marks);
  if (!timeIn || !timeOut) {
    // No time out yet: still show how late the time in was (the day is not paid until it is corrected, so nothing is
    // deducted for it).
    const hs = timeIn ? halfDayStart(date, shift, timeIn) : null;
    const lateRaw = timeIn ? Math.max(0, minutes(hs ?? start, timeIn)) : 0;
    return { ...base, status: "incomplete", timeIn, timeOut, lateMinutes: lateRaw > rules.graceMinutes ? lateRaw : 0, halfDay: hs !== null };
  }

  // Half-day rule: very late = half day from the half-day time in (e.g. 1 PM) to the shift end, no break. Late (after grace),
  // undertime and overtime are then counted against that half-day schedule (owner's rule, Dec 14 2026).
  // Rules 2 + 4 (Dec 16 2026): leaving more than N minutes (default 210) before the shift end, at or after the undertime
  // half-day time out (default 12:00 PM), = half day from the shift start to that time out, no undertime; late is counted
  // from the shift start. Leaving before that time out is a normal day with undertime. The late rule wins when both apply.
  const hs = halfDayStart(date, shift, timeIn);
  const he = hs ? null : halfDayEnd(date, shift, timeOut);
  const dayStart = hs ?? start;
  const dayEnd = he ?? end;
  const dayMinutes = hs ? minutes(hs, end) : he ? minutes(start, he) : scheduledMinutes;
  const lateRaw = Math.max(0, minutes(dayStart, timeIn));
  const lateMinutes = lateRaw > rules.graceMinutes ? lateRaw : 0;
  const undertimeMinutes = Math.max(0, minutes(timeOut, dayEnd));
  const regularMinutes = Math.max(0, dayMinutes - lateMinutes - undertimeMinutes);

  let overtimeClaimableMinutes = Math.max(0, minutes(end, timeOut));
  if (overtimeClaimableMinutes < rules.minOvertimeMinutes) overtimeClaimableMinutes = 0;
  const overtimeApprovedMinutes = Math.min(overtimeClaimableMinutes, Math.max(0, approvedOvertimeMinutes));

  const paidStart = lateMinutes > 0 ? timeIn : dayStart;
  const paidEnd = timeOut < dayEnd ? timeOut : dayEnd;
  // Night diff on the paid span, minus the break if the break is assumed mid-shift (not tracked).
  const nightDiffMinutes = Math.min(regularMinutes, nightMinutes(paidStart, paidEnd));
  const otEnd = new Date(end.getTime() + overtimeApprovedMinutes * MIN);
  const overtimeNightDiffMinutes = nightMinutes(end, otEnd);

  return {
    ...base,
    status: "present",
    timeIn,
    timeOut,
    regularMinutes,
    lateMinutes,
    undertimeMinutes,
    overtimeClaimableMinutes,
    overtimeApprovedMinutes,
    nightDiffMinutes,
    overtimeNightDiffMinutes,
    halfDay: hs !== null || he !== null,
  };
}

/** How far a set of punches (sorted) is from a shift: minutes off at clock-in plus minutes off at clock-out. */
export function shiftMismatch(date: string, shift: Shift, ps: Date[], marks?: PunchMarks): number {
  const { start, end } = shiftBounds(date, shift);
  const off = (a: Date, b: Date) => Math.abs(Math.round((a.getTime() - b.getTime()) / MIN));
  const { timeIn, timeOut } = pickInOut(ps, marks);
  return (timeIn ? off(timeIn, start) : 0) + (timeOut ? off(timeOut, end) : 0);
}

/** Minimum minutes a scheduled shift must be off before switching, and how much better the other shift must fit. */
export const AUTO_SHIFT_MIN_OFF = 90;
export const AUTO_SHIFT_MIN_GAIN = 60;

/**
 * "Switch to the matching shift" (Settings → Stores & shifts): when someone clearly worked a different shift than
 * scheduled (e.g. rostered Opening but clocked Closing hours), use the shift their punches fit best.
 * Returns the scheduled shift when it fits well enough, nobody clocked, or no other shift fits clearly better.
 */
export function matchShift(date: string, scheduled: Shift, candidates: Shift[], punches: Date[], marks?: PunchMarks): { shift: Shift; switched: boolean } {
  // The day's punches as the scheduled shift sees them; another shift must take all of them, so it can't
  // match on only part of the day.
  const ps = punchesForShift(date, scheduled, punches, marks).sort((a, b) => a.getTime() - b.getTime());
  if (ps.length === 0) return { shift: scheduled, switched: false };
  const own = shiftMismatch(date, scheduled, ps, marks);
  if (own < AUTO_SHIFT_MIN_OFF) return { shift: scheduled, switched: false };
  let best: Shift | null = null, bestScore = Infinity;
  for (const c of candidates) {
    if (c.start === scheduled.start && c.end === scheduled.end) continue;
    if (punchesForShift(date, c, ps, marks).length !== ps.length) continue;
    const s = shiftMismatch(date, c, punchesForShift(date, c, punches, marks).sort((a, b) => a.getTime() - b.getTime()), marks);
    if (s < bestScore) { best = c; bestScore = s; }
  }
  return best && bestScore + AUTO_SHIFT_MIN_GAIN <= own ? { shift: best, switched: true } : { shift: scheduled, switched: false };
}
