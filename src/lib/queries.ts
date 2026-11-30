import { sql } from "./db";
import { liveStatus, type BoardEmployee, type BoardRow } from "./board";
import { manilaDate } from "./attendance";

export interface StoreSummary {
  id: string;
  code: string;
  name: string;
  area: string | null;
  headcount: number;
  onDuty: number;
  clockedOut: number;
  lateNotIn: number;
  absent: number;
  lateToday: number;
  scheduled: number;
  dayOff: number;
}

const hhmm = (t: string) => t.slice(0, 5);

/** Load every active employee with their shift and recent punches, and compute live status. */
export async function loadBoard(now = new Date(), storeId?: string) {
  const today = manilaDate(now);
  const stores = await sql<{ id: string; code: string; name: string; area: string | null; grace_minutes: number }[]>`
    select id, code, name, area, grace_minutes from stores where active order by name`;
  const emps = await sql<
    { id: string; name: string; store_id: string; start_time: string | null; end_time: string | null; break_minutes: number | null; rest_days: number[] }[]
  >`
    select e.id, e.first_name || ' ' || e.last_name as name, e.store_id, s.start_time::text, s.end_time::text, s.break_minutes, e.rest_days
    from employees e left join shifts s on s.id = e.shift_id
    where e.active ${storeId ? sql`and e.store_id = ${storeId}` : sql``}
    order by e.last_name, e.first_name`;
  const ids = emps.map((e) => e.id);
  const since = new Date(now.getTime() - 36 * 3600_000);
  const punches = ids.length
    ? await sql<{ employee_id: string; punched_at: Date }[]>`
        select employee_id, punched_at from punches
        where employee_id = any(${ids}::uuid[]) and punched_at >= ${since} and punched_at <= ${now}`
    : [];
  const offs = ids.length
    ? await sql<{ employee_id: string; work_date: string }[]>`
        select employee_id, work_date::text from schedule_overrides
        where employee_id = any(${ids}::uuid[]) and shift_id is null and work_date between ${today}::date - 1 and ${today}::date`
    : [];

  const grace = new Map(stores.map((s) => [s.id, s.grace_minutes]));
  const rows: BoardRow[] = emps.map((e) => {
    const be: BoardEmployee = {
      id: e.id,
      name: e.name,
      storeId: e.store_id,
      shift: e.start_time && e.end_time ? { start: hhmm(e.start_time), end: hhmm(e.end_time), breakMinutes: e.break_minutes ?? 0 } : null,
      restDays: e.rest_days,
      offDates: offs.filter((o) => o.employee_id === e.id).map((o) => o.work_date),
      punches: punches.filter((p) => p.employee_id === e.id).map((p) => new Date(p.punched_at)),
    };
    return liveStatus(be, now, grace.get(e.store_id) ?? 15);
  });

  const summaries: StoreSummary[] = stores
    .filter((s) => !storeId || s.id === storeId)
    .map((s) => {
      const r = rows.filter((x) => x.storeId === s.id);
      const c = (st: BoardRow["status"]) => r.filter((x) => x.status === st).length;
      return {
        id: s.id, code: s.code, name: s.name, area: s.area,
        headcount: r.length,
        onDuty: c("on_duty"), clockedOut: c("clocked_out"), lateNotIn: c("late_not_in"), absent: c("absent"),
        scheduled: c("scheduled"), dayOff: c("day_off"),
        lateToday: r.filter((x) => x.lateMinutes > 0).length,
      };
    });
  return { rows, summaries };
}
