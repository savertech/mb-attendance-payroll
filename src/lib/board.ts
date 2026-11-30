// Live "who is on duty" status for the dashboard. Pure logic; data comes from src/lib/queries.ts.
import { manilaDate, punchesForShift, shiftBounds, type Shift } from "./attendance";

export type LiveStatus = "on_duty" | "clocked_out" | "late_not_in" | "absent" | "scheduled" | "day_off";

export interface BoardEmployee {
  id: string;
  name: string;
  storeId: string;
  shift: Shift | null; // null = no shift assigned
  restDays: number[]; // 0 = Sunday
  offDates: string[]; // schedule overrides that make a date a day off
  punches: Date[];
}

export interface BoardRow {
  id: string;
  name: string;
  storeId: string;
  status: LiveStatus;
  businessDate: string;
  shiftLabel: string;
  timeIn: Date | null;
  timeOut: Date | null;
  lateMinutes: number;
}

const MIN = 60_000;

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function isOff(e: BoardEmployee, date: string): boolean {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return e.restDays.includes(dow) || e.offDates.includes(date);
}

export function liveStatus(e: BoardEmployee, now: Date, graceMinutes = 15): BoardRow {
  const today = manilaDate(now);
  const base = { id: e.id, name: e.name, storeId: e.storeId, timeIn: null, timeOut: null, lateMinutes: 0 };
  if (!e.shift) return { ...base, status: "day_off", businessDate: today, shiftLabel: "No shift" };
  const shift = e.shift;
  const label = `${shift.start}–${shift.end}`;

  // An overnight shift that started yesterday may still be running.
  let date = today;
  const y = addDays(today, -1);
  const yb = shiftBounds(y, shift);
  if (!isOff(e, y) && now.getTime() <= yb.end.getTime() + 8 * 60 * MIN && yb.end > yb.start && shift.end <= shift.start) {
    if (punchesForShift(y, shift, e.punches).length > 0) date = y;
  }
  if (isOff(e, date)) return { ...base, status: "day_off", businessDate: date, shiftLabel: "Day off" };

  const { start, end } = shiftBounds(date, shift);
  const ps = punchesForShift(date, shift, e.punches.filter((p) => p <= now)).sort((a, b) => a.getTime() - b.getTime());
  if (ps.length === 0) {
    const late = Math.floor((now.getTime() - start.getTime()) / MIN);
    if (now > end) return { ...base, status: "absent", businessDate: date, shiftLabel: label };
    return { ...base, status: late > graceMinutes ? "late_not_in" : "scheduled", businessDate: date, shiftLabel: label };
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
    timeIn,
    timeOut: onDuty ? null : ps[ps.length - 1],
    lateMinutes,
  };
}
