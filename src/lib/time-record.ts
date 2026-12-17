// Payroll → Time Record: punches per employee per work day, middle punches included, repeat taps left out.
// A shift that crosses midnight is listed on the date it starts (work-day.ts), the same day payroll pays it on.
import { sql } from "./db";
import { EMPLOYEE_PAY_GROUP, ensurePayGroups } from "./pay-groups";
import { ensurePunchStore } from "./punch-store-column";
import { dropRepeatPunches, manilaTime, pickInOut } from "./attendance";
import { ensurePunchDirection, isPunchDirection, marksFrom, type PunchDirection } from "./punch-direction";
import { daysFrom, ensurePunchCorrections } from "./punch-corrections";
import { addDays, loadShiftOn, workDates } from "./work-day";

export const TIME_RECORD_MAX_DAYS = 62;
const PUNCH_SOURCE: Record<string, string> = { kiosk: "kiosk", manual: "added by staff" };

/** Label for a punch that did not come straight from a device: kiosk, staff entry or a file import. LAN pulls are device punches. */
export function punchSourceLabel(source: string, method: string | null): string | null {
  if (source === "import") return method === "lan" ? null : method === "usb" ? "USB import" : "file import";
  return PUNCH_SOURCE[source] ?? null;
}

export type TimeRecordPunch = {
  id: string; at: Date; source: string; method: string | null; place: string | null; direction: PunchDirection | null;
  /** Moved to this work day by staff (Payroll → Time Record), and who last corrected the punch. */
  moved: boolean; correctedBy: string | null;
};
/** firstPunch / lastPunch follow staff entries marked time in / time out; otherwise first and last by time. */
/** The day's shift the way payroll picks it (Schedule, else the profile's shift); dayOff when it is a rest day. */
export type TimeRecordShift = { name: string | null; start: string; end: string } | { dayOff: true } | null;
export type TimeRecordDay = { date: string; shift: TimeRecordShift; punches: TimeRecordPunch[]; repeats: number; firstPunch: Date | null; lastPunch: Date | null };
export type TimeRecordEmployee = {
  id: string; name: string; employeeNo: string; store: string; active: boolean; hiredOn: string | null; days: TimeRecordDay[];
};

type PunchRow = {
  employee_id: string; name: string; employee_no: string; store: string; active: boolean; hired_on: string | null;
  punched_at: Date; source: string; method: string | null; device_store: string | null; direction: string | null;
  id: string; work_date: string | null; corrected_by: string | null;
};

/**
 * Employees with punches on work days from to to (Manila dates, inclusive), sorted by store then name; days oldest first.
 * The early-morning time out of an overnight shift that started on `to` is included; one of a shift that started the
 * day before `from` is not.
 */
export async function loadTimeRecord(opts: { from: string; to: string; storeId?: string; employeeId?: string; payGroupId?: string }): Promise<TimeRecordEmployee[]> {
  await Promise.all([ensurePunchStore(), ensurePunchDirection(), ensurePunchCorrections(), ensurePayGroups()]);
  const rows = await sql<PunchRow[]>`
    select p.employee_id::text, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, e.active, e.hired_on::text,
           p.punched_at, p.source, p.method, ds.name as device_store, p.direction,
           p.id::text, p.work_date::text, p.corrected_by
    from punches p
    join employees e on e.id = p.employee_id join stores s on s.id = e.store_id
    left join devices d on d.id = p.device_id left join stores ds on ds.id = coalesce(p.store_id, d.store_id)
    where p.punched_at >= ${manilaTime(opts.from, "00:00", -1)} and p.punched_at < ${manilaTime(opts.to, "00:00", 2)}
      ${opts.storeId ? sql`and e.store_id = ${opts.storeId}::uuid` : sql``}
      ${opts.employeeId ? sql`and p.employee_id = ${opts.employeeId}::uuid` : sql``}
      ${opts.payGroupId ? sql`and ${sql.unsafe(EMPLOYEE_PAY_GROUP.replaceAll("st.", "s."))} = ${opts.payGroupId}::uuid` : sql``}
    order by p.punched_at`;

  const rowsBy = new Map<string, PunchRow[]>();
  for (const r of rows) (rowsBy.get(r.employee_id) ?? rowsBy.set(r.employee_id, []).get(r.employee_id)!).push(r);
  const shiftOnFor = await loadShiftOn(
    [...rowsBy.keys()], addDays(opts.from, -2), addDays(opts.to, 2),
    (id) => (rowsBy.get(id) ?? []).map((r) => new Date(r.punched_at)), (id) => marksFrom(rowsBy.get(id) ?? []),
  );

  const emps = new Map<string, TimeRecordEmployee & { byDay: Map<string, PunchRow[]> }>();
  const shiftOnBy = new Map<string, ReturnType<typeof shiftOnFor>>();
  const dayOfBy = new Map<string, (p: Date) => string>();
  for (const r of rows) {
    const shiftOn = shiftOnBy.get(r.employee_id) ?? shiftOnBy.set(r.employee_id, shiftOnFor(r.employee_id)).get(r.employee_id)!;
    const mine = rowsBy.get(r.employee_id) ?? [];
    const dayOf = dayOfBy.get(r.employee_id)
      ?? dayOfBy.set(r.employee_id, workDates(mine.map((x) => new Date(x.punched_at)), shiftOn, marksFrom(mine), daysFrom(mine))).get(r.employee_id)!;
    const d = dayOf(new Date(r.punched_at));
    if (d < opts.from || d > opts.to) continue;
    const e = emps.get(r.employee_id) ?? emps.set(r.employee_id, {
      id: r.employee_id, name: r.name, employeeNo: r.employee_no, store: r.store, active: r.active, hiredOn: r.hired_on, days: [], byDay: new Map(),
    }).get(r.employee_id)!;
    (e.byDay.get(d) ?? e.byDay.set(d, []).get(d)!).push(r);
  }
  return [...emps.values()].map(({ byDay, ...e }) => ({
    ...e,
    days: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, ps]) => {
      // Leave out repeats the same way payroll does.
      const marks = marksFrom(ps);
      const kept = new Set(dropRepeatPunches(ps.map((x) => new Date(x.punched_at)), undefined, marks).map((x) => x.getTime()));
      const shown = ps.filter((x) => kept.delete(new Date(x.punched_at).getTime()));
      const { timeIn, timeOut } = pickInOut(shown.map((x) => new Date(x.punched_at)), marks);
      const shiftOn = shiftOnBy.get(e.id)!;
      const sh = shiftOn(date);
      const shift: TimeRecordShift = shiftOn.dayOff?.(date) ? { dayOff: true } : sh ? { name: sh.name ?? null, start: sh.start, end: sh.end } : null;
      return {
        date,
        shift,
        punches: shown.map((x) => ({
          id: x.id, moved: x.work_date === date, correctedBy: x.corrected_by,
          at: new Date(x.punched_at), source: x.source, method: x.method,
          place: x.device_store && x.device_store !== x.store ? x.device_store : null,
          direction: isPunchDirection(x.direction) ? x.direction : null,
        })),
        repeats: ps.length - shown.length,
        firstPunch: timeIn,
        lastPunch: timeOut,
      };
    }),
  })).sort((a, b) => a.store.localeCompare(b.store) || a.name.localeCompare(b.name));
}
