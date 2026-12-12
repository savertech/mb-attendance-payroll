// Daily attendance computation. All business times are Asia/Manila (UTC+8, no DST).

export const MANILA_OFFSET_MIN = 8 * 60;
const MIN = 60_000;

export interface Shift {
  start: string; // "HH:MM" local
  end: string; // "HH:MM" local; if <= start the shift ends the next day
  breakMinutes: number; // unpaid break inside the shift
  name?: string; // display name, e.g. "Opening"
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

/** Punches this many minutes or less after the last kept punch are repeats (a double tap, or a retry after "please try again"). */
export const REPEAT_PUNCH_MINUTES = 3;

/**
 * Sorted punches with repeats left out: a punch within REPEAT_PUNCH_MINUTES of the last kept punch is dropped,
 * so a double tap is one punch. The first punch of each burst is the one kept.
 */
export function dropRepeatPunches(punches: Date[], windowMinutes = REPEAT_PUNCH_MINUTES): Date[] {
  const sorted = [...punches].sort((a, b) => a.getTime() - b.getTime());
  const kept: Date[] = [];
  for (const p of sorted) {
    const last = kept[kept.length - 1];
    if (last && p.getTime() - last.getTime() <= windowMinutes * MIN) continue;
    kept.push(p);
  }
  return kept;
}

/**
 * Punches that belong to a shift, sorted, repeats left out: from 4h before shift start up to 8h after shift end.
 * Lets overnight shifts and late OT stay on the right business day.
 */
export function punchesForShift(date: string, shift: Shift, punches: Date[]): Date[] {
  const { start, end } = shiftBounds(date, shift);
  const from = start.getTime() - 4 * 60 * MIN;
  const to = end.getTime() + 8 * 60 * MIN;
  return dropRepeatPunches(punches.filter((p) => p.getTime() >= from && p.getTime() <= to));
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

export function computeDay(
  date: string,
  shift: Shift,
  punches: Date[],
  rules: AttendanceRules = DEFAULT_RULES,
  approvedOvertimeMinutes = 0,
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
  };
  const sorted = punchesForShift(date, shift, punches).sort((x, y) => x.getTime() - y.getTime());
  if (sorted.length === 0) return base;
  // Pay uses only the first punch (time in) and the last (time out); punches in between are not read as breaks.
  const timeIn = sorted[0];
  if (sorted.length === 1) return { ...base, status: "incomplete", timeIn };
  const timeOut = sorted[sorted.length - 1];

  const lateRaw = Math.max(0, minutes(start, timeIn));
  const lateMinutes = lateRaw > rules.graceMinutes ? lateRaw : 0;
  const undertimeMinutes = Math.max(0, minutes(timeOut, end));
  const regularMinutes = Math.max(0, scheduledMinutes - lateMinutes - undertimeMinutes);

  let overtimeClaimableMinutes = Math.max(0, minutes(end, timeOut));
  if (overtimeClaimableMinutes < rules.minOvertimeMinutes) overtimeClaimableMinutes = 0;
  const overtimeApprovedMinutes = Math.min(overtimeClaimableMinutes, Math.max(0, approvedOvertimeMinutes));

  const paidStart = lateMinutes > 0 ? timeIn : start;
  const paidEnd = timeOut < end ? timeOut : end;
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
  };
}

/** How far a set of punches (sorted) is from a shift: minutes off at clock-in plus minutes off at clock-out. */
export function shiftMismatch(date: string, shift: Shift, ps: Date[]): number {
  const { start, end } = shiftBounds(date, shift);
  const off = (a: Date, b: Date) => Math.abs(Math.round((a.getTime() - b.getTime()) / MIN));
  return off(ps[0], start) + (ps.length > 1 ? off(ps[ps.length - 1], end) : 0);
}

/** Minimum minutes a scheduled shift must be off before switching, and how much better the other shift must fit. */
export const AUTO_SHIFT_MIN_OFF = 90;
export const AUTO_SHIFT_MIN_GAIN = 60;

/**
 * "Switch to the matching shift" (Settings → Stores & shifts): when someone clearly worked a different shift than
 * scheduled (e.g. rostered Opening but clocked Closing hours), use the shift their punches fit best.
 * Returns the scheduled shift when it fits well enough, nobody clocked, or no other shift fits clearly better.
 */
export function matchShift(date: string, scheduled: Shift, candidates: Shift[], punches: Date[]): { shift: Shift; switched: boolean } {
  // The day's punches as the scheduled shift sees them; another shift must take all of them, so it can't
  // match on only part of the day.
  const ps = punchesForShift(date, scheduled, punches).sort((a, b) => a.getTime() - b.getTime());
  if (ps.length === 0) return { shift: scheduled, switched: false };
  const own = shiftMismatch(date, scheduled, ps);
  if (own < AUTO_SHIFT_MIN_OFF) return { shift: scheduled, switched: false };
  let best: Shift | null = null, bestScore = Infinity;
  for (const c of candidates) {
    if (c.start === scheduled.start && c.end === scheduled.end) continue;
    if (punchesForShift(date, c, ps).length !== ps.length) continue;
    const s = shiftMismatch(date, c, punchesForShift(date, c, punches).sort((a, b) => a.getTime() - b.getTime()));
    if (s < bestScore) { best = c; bestScore = s; }
  }
  return best && bestScore + AUTO_SHIFT_MIN_GAIN <= own ? { shift: best, switched: true } : { shift: scheduled, switched: false };
}
