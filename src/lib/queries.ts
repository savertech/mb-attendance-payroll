import { ensureHalfDay, halfDayOf, loadHalfDayRule } from "./half-day";
import { sql } from "./db";
import { ensurePunchStore } from "./punch-store-column";
import { ensurePunchDirection, marksFrom } from "./punch-direction";
import { daysFrom, ensurePunchCorrections } from "./punch-corrections";
import { liveStatus, type BoardEmployee, type BoardRow } from "./board";
import { autoMatchCandidates } from "./attendance-settings";
import { manilaDate } from "./attendance";
import { ensureStoreBoardOrder, compareBoardOrder } from "./store-board-order";

export interface StoreSummary {
  id: string;
  code: string;
  name: string;
  area: string | null;
  boardRow: number | null;
  boardPosition: number | null;
  headcount: number;
  onDuty: number;
  clockedOut: number;
  lateNotIn: number;
  absent: number;
  lateToday: number;
  /** Staff working a half day today (half-day rule). */
  halfDay: number;
  scheduled: number;
  dayOff: number;
}

const hhmm = (t: string) => t.slice(0, 5);

/** Load every active employee with their shift and recent punches, and compute live status. */
export async function loadBoard(now = new Date(), storeId?: string) {
  await Promise.all([ensurePunchStore(), ensureStoreBoardOrder(), ensurePunchDirection(), ensurePunchCorrections(), ensureHalfDay()]);
  const today = manilaDate(now);
  // From the start of yesterday (Manila), so a shift or open day that began yesterday is seen whole.
  const since = new Date(now.getTime() - 48 * 3600_000);
  // Every query at once: each is a round trip to Supabase, so running them one after another made the dashboard slow.
  // Punches and roster filter by the same active employees through a subquery instead of waiting for the employee list.
  const activeIds = sql`select id from employees where active ${storeId ? sql`and store_id = ${storeId}` : sql``}`;
  const [stores, emps, punches, roster, autoShifts, halfDayRule] = await Promise.all([
    sql<{ id: string; code: string; name: string; area: string | null; grace_minutes: number; board_row: number | null; board_position: number | null }[]>`
      select id, code, name, area, grace_minutes, board_row, board_position from stores where active order by name`,
    sql<
      { id: string; name: string; store_id: string; start_time: string | null; end_time: string | null; break_minutes: number | null; rest_days: number[]; shift_name: string | null; half_day: boolean | null }[]
    >`
      select e.id, e.first_name || ' ' || e.last_name as name, e.store_id, s.start_time::text, s.end_time::text, s.break_minutes, e.rest_days, s.name as shift_name, s.half_day
      from employees e left join shifts s on s.id = e.shift_id
      where e.active ${storeId ? sql`and e.store_id = ${storeId}` : sql``}
      order by e.last_name, e.first_name`,
    sql<{ employee_id: string; punched_at: Date; store_id: string | null; direction: string | null; work_date: string | null }[]>`
      select p.employee_id, p.punched_at, coalesce(p.store_id, d.store_id) as store_id, p.direction, p.work_date::text from punches p left join devices d on d.id = p.device_id
      where p.employee_id in (${activeIds}) and p.deleted_at is null and p.punched_at >= ${since} and p.punched_at <= ${now}
      order by p.punched_at`,
    sql<{ employee_id: string; work_date: string; start_time: string | null; end_time: string | null; break_minutes: number | null; shift_name: string | null; half_day: boolean | null }[]>`
      select o.employee_id, o.work_date::text, s.start_time::text, s.end_time::text, s.break_minutes, s.name as shift_name, s.half_day
      from schedule_overrides o left join shifts s on s.id = o.shift_id
      where o.employee_id in (${activeIds}) and o.work_date between ${today}::date - 2 and ${today}::date`,
    autoMatchCandidates(),
    loadHalfDayRule(),
  ]);

  const grace = new Map(stores.map((s) => [s.id, s.grace_minutes]));
  // Punches and roster entries by employee, so each row doesn't scan every punch.
  const punchesBy = new Map<string, typeof punches[number][]>();
  for (const p of punches) (punchesBy.get(p.employee_id) ?? punchesBy.set(p.employee_id, []).get(p.employee_id)!).push(p);
  const rosterBy = new Map<string, typeof roster[number][]>();
  for (const o of roster) (rosterBy.get(o.employee_id) ?? rosterBy.set(o.employee_id, []).get(o.employee_id)!).push(o);
  const rows: BoardRow[] = emps.map((e) => {
    const be: BoardEmployee = {
      id: e.id,
      name: e.name,
      storeId: e.store_id,
      shift: e.start_time && e.end_time ? { start: hhmm(e.start_time), end: hhmm(e.end_time), breakMinutes: e.break_minutes ?? 0, name: e.shift_name ?? undefined, halfDay: halfDayOf(e.half_day, halfDayRule) } : null,
      restDays: e.rest_days,
      schedule: Object.fromEntries(
        (rosterBy.get(e.id) ?? []).map((o) => [
          o.work_date,
          o.start_time && o.end_time ? { start: hhmm(o.start_time), end: hhmm(o.end_time), breakMinutes: o.break_minutes ?? 0, name: o.shift_name ?? undefined, halfDay: halfDayOf(o.half_day, halfDayRule) } : null,
        ]),
      ),
      punches: (punchesBy.get(e.id) ?? []).map((p) => new Date(p.punched_at)),
      marks: marksFrom(punchesBy.get(e.id) ?? []),
      days: daysFrom(punchesBy.get(e.id) ?? []),
      autoShifts,
    };
    const row = liveStatus(be, now, grace.get(e.store_id) ?? 15);
    // Clocked in at another store's device or kiosk: remember where, so the dashboard can show it.
    if (row.timeIn && (row.status === "on_duty" || row.status === "clocked_out")) {
      const last = (punchesBy.get(e.id) ?? []).filter((p) => new Date(p.punched_at) >= row.timeIn!).at(-1);
      if (last?.store_id && last.store_id !== e.store_id) row.atStoreId = last.store_id;
    }
    return row;
  });

  const summaries: StoreSummary[] = stores
    .filter((s) => !storeId || s.id === storeId)
    .map((s) => {
      const r = rows.filter((x) => x.storeId === s.id);
      const c = (st: BoardRow["status"]) => r.filter((x) => x.status === st).length;
      return {
        id: s.id, code: s.code, name: s.name, area: s.area, boardRow: s.board_row, boardPosition: s.board_position,
        headcount: r.length,
        onDuty: c("on_duty"), clockedOut: c("clocked_out"), lateNotIn: c("late_not_in"), absent: c("absent"),
        scheduled: c("scheduled"), dayOff: c("day_off"),
        lateToday: r.filter((x) => x.lateMinutes > 0).length,
        halfDay: r.filter((x) => x.halfDay).length,
      };
    })
    .sort(compareBoardOrder);
  return { rows, summaries };
}
