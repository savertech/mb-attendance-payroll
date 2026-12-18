// Attendance options (Settings → Stores & shifts). Off until someone turns them on.
import { sql } from "./db";
import { ensureShiftNightDiff, nightDiffRateOf } from "./shift-night-diff";
import { halfDayOf, loadHalfDayRule } from "./half-day";
import type { Shift } from "./attendance";

const CREATE = `
create table if not exists attendance_settings (
  id smallint primary key default 1 check (id = 1),
  auto_match_shift boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id)
)`; // same as supabase/migrations/0011_attendance_settings.sql

export async function loadAutoMatchShift(): Promise<boolean> {
  try {
    const [r] = await sql<{ auto_match_shift: boolean }[]>`select auto_match_shift from attendance_settings where id = 1`;
    return r?.auto_match_shift ?? false;
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return false; // table not created yet
    throw e;
  }
}

export async function saveAutoMatchShift(on: boolean, accountId: string) {
  await sql.unsafe(CREATE);
  await sql`
    insert into attendance_settings (id, auto_match_shift, updated_at, updated_by) values (1, ${on}, now(), ${accountId})
    on conflict (id) do update set auto_match_shift = excluded.auto_match_shift, updated_at = now(), updated_by = excluded.updated_by`;
}

/** Shifts that can be matched to (in use), or [] when the option is off. */
export async function autoMatchCandidates(): Promise<Shift[]> {
  // Both at once (one round trip to the database instead of two); the shifts are dropped when the option is off.
  const [on, shifts] = await Promise.all([loadAutoMatchShift(), loadActiveShifts()]);
  return on ? shifts : [];
}

/** All shifts in use, for matching punches to a shift. */
export async function loadActiveShifts(): Promise<Shift[]> {
  await ensureShiftNightDiff();
  const rule = await loadHalfDayRule();
  const rows = await sql<{ name: string; start_time: string; end_time: string; break_minutes: number; night_diff: boolean; night_diff_rate: string; half_day: boolean }[]>`
    select name, to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time, break_minutes,
           night_diff, night_diff_rate::text, half_day
    from shifts where active order by start_time`;
  return rows.map((r) => ({ name: r.name, start: r.start_time, end: r.end_time, breakMinutes: r.break_minutes,
    nightDiffPerHour: nightDiffRateOf(r.night_diff, r.night_diff_rate), halfDay: halfDayOf(r.half_day, rule) }));
}
