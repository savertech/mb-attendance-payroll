// Report data computed on the fly from punches and the schedule (no payroll run needed).
import { sql } from "./db";
import { computeDay, matchShift, type Shift } from "./attendance";
import { ensurePunchDirection, marksFrom } from "./punch-direction";
import { daysFrom, ensurePunchCorrections } from "./punch-corrections";
import { chosenDays } from "./work-day";
import { autoMatchCandidates } from "./attendance-settings";
import { ensureHalfDay, halfDayOf, loadHalfDayRule } from "./half-day";
import { datesBetween, dayOfWeek } from "./periods";

const hhmm = (t: string) => t.slice(0, 5);
export const MAX_REPORT_DAYS = 62;

export interface UtOtDay {
  date: string;
  shift: string;
  timeIn: Date | null;
  timeOut: Date | null;
  lateMinutes: number;
  undertimeMinutes: number;
  otMinutes: number; // worked past shift end (meets the store's minimum)
  otStatus: "approved" | "pending" | "rejected" | null;
  otApprovedMinutes: number;
}

export interface UtOtRow {
  employeeId: string;
  employeeNo: string;
  name: string;
  store: string;
  daysWorked: number;
  lateMinutes: number;
  undertimeMinutes: number;
  otMinutes: number;
  otApprovedMinutes: number;
  otPendingMinutes: number;
  otRejectedMinutes: number;
  days: UtOtDay[]; // only days with late, undertime or overtime
}

export async function undertimeOvertime(from: string, to: string, storeId?: string): Promise<UtOtRow[]> {
  const dates = datesBetween(from, to);
  if (dates.length === 0 || dates.length > MAX_REPORT_DAYS) throw new Error(`Choose a range of 1 to ${MAX_REPORT_DAYS} days.`);
  await ensureHalfDay();
  const emps = await sql<{
    id: string; employee_no: string; name: string; store: string; rest_days: number[]; shift_name: string | null;
    start_time: string | null; end_time: string | null; break_minutes: number | null; grace_minutes: number; min_overtime_minutes: number;
    half_day: boolean | null;
  }[]>`
    select e.id, e.employee_no, e.last_name || ', ' || e.first_name as name, st.name as store, e.rest_days, s.name as shift_name,
           s.start_time::text, s.end_time::text, s.break_minutes, st.grace_minutes, st.min_overtime_minutes, s.half_day
    from employees e join stores st on st.id = e.store_id left join shifts s on s.id = e.shift_id
    where e.active ${storeId ? sql`and e.store_id = ${storeId}` : sql``}
    order by st.name, e.last_name, e.first_name`;
  const ids = emps.map((e) => e.id);
  if (ids.length === 0) return [];
  const halfDayRule = await loadHalfDayRule();
  const fromTs = new Date(new Date(`${from}T00:00:00+08:00`).getTime() - 12 * 3600_000);
  const toTs = new Date(new Date(`${to}T23:59:59+08:00`).getTime() + 36 * 3600_000);
  await Promise.all([ensurePunchDirection(), ensurePunchCorrections()]);
  const [punches, overrides, ot, autoShifts] = await Promise.all([
    sql<{ employee_id: string; punched_at: Date; direction: string | null; work_date: string | null }[]>`
      select employee_id, punched_at, direction, work_date::text from punches where employee_id = any(${ids}::uuid[]) and deleted_at is null and punched_at between ${fromTs} and ${toTs}`,
    sql<{ employee_id: string; work_date: string; shift_name: string | null; start_time: string | null; end_time: string | null; break_minutes: number | null; half_day: boolean | null }[]>`
      select o.employee_id, o.work_date::text, s.name as shift_name, s.start_time::text, s.end_time::text, s.break_minutes, s.half_day
      from schedule_overrides o left join shifts s on s.id = o.shift_id
      where o.employee_id = any(${ids}::uuid[]) and o.work_date between ${from} and ${to}`,
    sql<{ employee_id: string; work_date: string; minutes: number; status: "approved" | "pending" | "rejected" }[]>`
      select employee_id, work_date::text, minutes, status from overtime_requests
      where employee_id = any(${ids}::uuid[]) and work_date between ${from} and ${to}`,
    autoMatchCandidates(),
  ]);

  return emps.map((e) => {
    const mineRows = punches.filter((p) => p.employee_id === e.id);
    const mine = mineRows.map((p) => new Date(p.punched_at));
    const marks = marksFrom(mineRows);
    // Punches moved to another work day on Payroll → Time Record (with their repeat taps) count only on that day.
    const chosen = chosenDays(mine, daysFrom(mineRows));
    const row: UtOtRow = {
      employeeId: e.id, employeeNo: e.employee_no, name: e.name, store: e.store, daysWorked: 0, lateMinutes: 0,
      undertimeMinutes: 0, otMinutes: 0, otApprovedMinutes: 0, otPendingMinutes: 0, otRejectedMinutes: 0, days: [],
    };
    for (const date of dates) {
      const ov = overrides.find((o) => o.employee_id === e.id && o.work_date === date);
      const off = ov ? ov.start_time === null : e.rest_days.includes(dayOfWeek(date));
      const src = ov && ov.start_time ? ov : e;
      if (!src.start_time || !src.end_time) continue;
      const scheduled: Shift = { start: hhmm(src.start_time), end: hhmm(src.end_time), breakMinutes: src.break_minutes ?? 60, name: (ov?.shift_name ?? e.shift_name) ?? undefined,
        halfDay: halfDayOf(src.half_day, halfDayRule) };
      const dayPs = chosen.size ? mine.filter((p) => !chosen.has(p.getTime()) || chosen.get(p.getTime()) === date) : mine;
      const moved = new Set(dayPs.filter((p) => chosen.get(p.getTime()) === date).map((p) => p.getTime()));
      const m = !off && autoShifts.length ? matchShift(date, scheduled, autoShifts, dayPs, marks) : { shift: scheduled, switched: false };
      const shift = m.shift;
      const d = computeDay(date, shift, dayPs, { graceMinutes: e.grace_minutes, minOvertimeMinutes: e.min_overtime_minutes }, Infinity, marks, moved);
      if (d.status !== "present") continue;
      row.daysWorked++;
      // A worked day off is measured against the usual shift, like payroll: late, undertime and overtime all apply.
      const late = d.lateMinutes;
      const ut = d.undertimeMinutes;
      const otMin = d.overtimeClaimableMinutes;
      const req = ot.find((o) => o.employee_id === e.id && o.work_date === date);
      const status = otMin > 0 ? (req?.status ?? "pending") : null;
      const approved = status === "approved" ? Math.min(otMin, req!.minutes) : 0;
      row.lateMinutes += late;
      row.undertimeMinutes += ut;
      row.otMinutes += otMin;
      row.otApprovedMinutes += approved;
      if (status === "pending") row.otPendingMinutes += otMin;
      if (status === "rejected") row.otRejectedMinutes += otMin;
      if (late || ut || otMin) {
        row.days.push({
          date, shift: `${shift.name ?? ""} ${shift.start}–${shift.end}${m.switched ? " (matched)" : ""}`.trim(), timeIn: d.timeIn, timeOut: d.timeOut,
          lateMinutes: late, undertimeMinutes: ut, otMinutes: otMin, otStatus: status, otApprovedMinutes: approved,
        });
      }
    }
    return row;
  });
}

export const hm = (min: number) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}` : "—");
