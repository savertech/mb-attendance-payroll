// Work day of a punch: the date whose shift the punch belongs to. An overnight shift (e.g. 7 PM Dec 1 to 5 AM Dec 2)
// belongs to the date it starts, so its after-midnight time out is listed on Dec 1, the same day payroll pays it on.
import { sql } from "./db";
import { manilaDate, matchShift, shiftBounds, type PunchMarks, type Shift } from "./attendance";
import { autoMatchCandidates } from "./attendance-settings";
import { dayOfWeek } from "./periods";

const H = 3_600_000;

export const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/**
 * The employee's shift on a date, or null when they have none (then punches stay on their calendar date). On a day off
 * it is still their regular shift (payroll measures a worked day off against it); dayOff tells whether the date is one.
 */
export type ShiftOn = ((date: string) => Shift | null) & { dayOff?: (date: string) => boolean };

/**
 * The date a punch counts for. Looks at the shifts of the punch's calendar date and the days before and after, using
 * the same window payroll uses (4 hours before shift start to 8 hours after shift end), and picks the shift the punch
 * is closest to. No shift fits: the calendar date.
 */
export function workDateOf(p: Date, shiftOn: ShiftOn): string {
  const cal = manilaDate(p);
  const t = p.getTime();
  let best = cal;
  let bestDist = Infinity;
  // Calendar date first so a tie keeps it.
  for (const date of [cal, addDays(cal, -1), addDays(cal, 1)]) {
    const sh = shiftOn(date);
    if (!sh) continue;
    const { start, end } = shiftBounds(date, sh);
    const s = start.getTime(), e = end.getTime();
    if (t < s - 4 * H || t > e + 8 * H) continue;
    const dist = t < s ? s - t : t > e ? t - e : 0;
    if (dist < bestDist) { best = date; bestDist = dist; }
  }
  return best;
}

/**
 * The punches that count for one work day: those whose work day (workDateOf) is that date. Payroll used to take every
 * punch in the day's shift window, so a punch near the next day's shift (e.g. an 8:24 AM time in after a 3 PM–1 AM
 * shift) was also read as the earlier day's time in, while Time Record showed it only on its own day.
 */
export function punchesOfWorkDay(date: string, punches: Date[], shiftOn: ShiftOn): Date[] {
  return punches.filter((p) => workDateOf(p, shiftOn) === date);
}

const hhmm = (t: string) => t.slice(0, 5);

/**
 * Each employee's shift per date between from and to (Manila dates, inclusive), the way payroll picks it: the Schedule's
 * shift for that date, else their regular shift (also on a day off, as payroll measures a worked day off against it),
 * switched to the matching shift when Settings → Stores & shifts "Switch to the matching shift automatically" is on.
 */
export async function loadShiftOn(
  employeeIds: string[], from: string, to: string,
  punchesOf: (employeeId: string) => Date[] = () => [], marksOf: (employeeId: string) => PunchMarks | undefined = () => undefined,
): Promise<(employeeId: string) => ShiftOn> {
  if (employeeIds.length === 0) return () => Object.assign(() => null, { dayOff: () => false });
  const [emps, overrides, candidates] = await Promise.all([
    sql<{ id: string; rest_days: number[]; shift_name: string | null; start_time: string | null; end_time: string | null; break_minutes: number | null }[]>`
      select e.id::text, e.rest_days, s.name as shift_name, s.start_time::text, s.end_time::text, s.break_minutes
      from employees e left join shifts s on s.id = e.shift_id where e.id = any(${employeeIds}::uuid[])`,
    sql<{ employee_id: string; work_date: string; shift_name: string | null; start_time: string | null; end_time: string | null; break_minutes: number | null }[]>`
      select o.employee_id::text, o.work_date::text, s.name as shift_name, s.start_time::text, s.end_time::text, s.break_minutes
      from schedule_overrides o left join shifts s on s.id = o.shift_id
      where o.employee_id = any(${employeeIds}::uuid[]) and o.work_date between ${from}::date and ${to}::date`,
    autoMatchCandidates(),
  ]);
  const empById = new Map(emps.map((e) => [e.id, e]));
  const ovBy = new Map(overrides.map((o) => [`${o.employee_id}|${o.work_date}`, o]));
  return (employeeId) => {
    const e = empById.get(employeeId);
    const cache = new Map<string, Shift | null>();
    // Schedule "Day off" for the date, else the profile's rest days when the Schedule leaves the date on Default.
    const dayOff = (date: string) => {
      if (!e) return false;
      const ov = ovBy.get(`${employeeId}|${date}`);
      return ov ? ov.start_time === null : e.rest_days.includes(dayOfWeek(date));
    };
    const shiftOn = (date: string) => {
      if (cache.has(date)) return cache.get(date)!;
      let shift: Shift | null = null;
      if (e) {
        const ov = ovBy.get(`${employeeId}|${date}`);
        const src = ov?.start_time ? ov : e;
        if (src.start_time && src.end_time) {
          shift = { start: hhmm(src.start_time), end: hhmm(src.end_time), breakMinutes: src.break_minutes ?? 60, name: src.shift_name ?? undefined };
          if (!dayOff(date) && candidates.length) shift = matchShift(date, shift, candidates, punchesOf(employeeId), marksOf(employeeId)).shift;
        }
      }
      cache.set(date, shift);
      return shift;
    };
    return Object.assign(shiftOn, { dayOff });
  };
}
