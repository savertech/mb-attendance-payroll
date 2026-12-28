import { sql } from "./db";
import type { HalfDayRule } from "./attendance";

// Same as supabase/migrations/0032_shift_half_day.sql + 0034_half_day_undertime.sql + 0035_half_day_time_out.sql.
const SETUP = `
alter table shifts add column if not exists half_day boolean not null default false;
create table if not exists attendance_settings (
  id smallint primary key default 1 check (id = 1),
  auto_match_shift boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id)
);
alter table attendance_settings add column if not exists half_day_late_minutes int not null default 150;
alter table attendance_settings add column if not exists half_day_time_in time not null default '13:00';
alter table attendance_settings add column if not exists half_day_undertime_minutes int not null default 210;
alter table attendance_settings add column if not exists half_day_time_out time not null default '12:00';
alter table attendance_days add column if not exists half_day boolean not null default false;
`;

/**
 * The owner's rules (Dec 14 + 16 2026): late more than 150 minutes = half day from 1 PM; undertime more than 210 minutes
 * with a time out from 12 PM on = half day until 12 PM.
 */
export const DEFAULT_HALF_DAY_RULE: HalfDayRule = { lateMinutes: 150, undertimeMinutes: 210, timeIn: "13:00", timeOut: "12:00" };

const g = globalThis as unknown as { __halfDaySetup?: Promise<unknown> };
/** Makes sure the half-day columns exist (shift tick box, rule values, attendance day flag). */
export function ensureHalfDay(): Promise<unknown> {
  g.__halfDaySetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__halfDaySetup = undefined;
    throw e;
  });
  return g.__halfDaySetup;
}

/** The half-day rule values from Settings → Stores & Shifts (defaults when never saved). */
export async function loadHalfDayRule(): Promise<HalfDayRule> {
  await ensureHalfDay();
  const [r] = await sql<{ half_day_late_minutes: number; half_day_undertime_minutes: number; half_day_time_in: string; half_day_time_out: string }[]>`
    select half_day_late_minutes, half_day_undertime_minutes, to_char(half_day_time_in, 'HH24:MI') as half_day_time_in,
           to_char(half_day_time_out, 'HH24:MI') as half_day_time_out
    from attendance_settings where id = 1`;
  return r
    ? { lateMinutes: r.half_day_late_minutes, undertimeMinutes: r.half_day_undertime_minutes, timeIn: r.half_day_time_in, timeOut: r.half_day_time_out }
    : DEFAULT_HALF_DAY_RULE;
}

export async function saveHalfDayRule(rule: HalfDayRule, accountId: string) {
  await ensureHalfDay();
  await sql`
    insert into attendance_settings (id, half_day_late_minutes, half_day_undertime_minutes, half_day_time_in, half_day_time_out, updated_at, updated_by)
    values (1, ${rule.lateMinutes}, ${rule.undertimeMinutes ?? DEFAULT_HALF_DAY_RULE.undertimeMinutes!}, ${rule.timeIn},
            ${rule.timeOut ?? DEFAULT_HALF_DAY_RULE.timeOut!}, now(), ${accountId})
    on conflict (id) do update set half_day_late_minutes = excluded.half_day_late_minutes,
      half_day_undertime_minutes = excluded.half_day_undertime_minutes, half_day_time_out = excluded.half_day_time_out,
      half_day_time_in = excluded.half_day_time_in, updated_at = now(), updated_by = excluded.updated_by`;
}

/** The rule for a shift: the rule when its Half-day box is ticked, else null. */
export function halfDayOf(on: boolean | null | undefined, rule: HalfDayRule): HalfDayRule | null {
  return on ? rule : null;
}
