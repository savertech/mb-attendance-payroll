// Payroll → Time Record punch corrections: a punch moved to another work day (punches.work_date) and/or marked as a
// time in or time out (punches.direction). Payroll and Time Record follow them; blank = read automatically.
import { sql } from "./db";
import { ensurePunchDirection } from "./punch-direction";

// Same as supabase/migrations/0036_punch_corrections.sql and 0037_punch_deleted.sql.
const SETUP = `
alter table punches add column if not exists work_date date;
alter table punches add column if not exists corrected_by text;
alter table punches add column if not exists corrected_at timestamptz;
alter table punches add column if not exists deleted_at timestamptz;
alter table punches add column if not exists deleted_by text;`;

const g = globalThis as unknown as { __punchCorrectionsSetup?: Promise<unknown> };
/** Makes sure punches.work_date / corrected_by / corrected_at / deleted_at / deleted_by (and punches.direction) exist. */
export function ensurePunchCorrections(): Promise<unknown> {
  g.__punchCorrectionsSetup ??= Promise.all([ensurePunchDirection(), sql.unsafe(SETUP)]).catch((e) => {
    g.__punchCorrectionsSetup = undefined;
    throw e;
  });
  return g.__punchCorrectionsSetup;
}

/** Work days chosen by staff, keyed by punch time in ms (workDates follows them before anything else). */
export type PunchDays = ReadonlyMap<number, string>;

/** PunchDays from loaded punch rows (rows without a chosen work day are left out). */
export function daysFrom(rows: readonly { punched_at: Date; work_date?: string | null }[]): Map<number, string> {
  const m = new Map<number, string>();
  for (const r of rows) if (r.work_date) m.set(new Date(r.punched_at).getTime(), String(r.work_date).slice(0, 10));
  return m;
}

/** "delete" / "restore" mark the punch deleted (punches.deleted_at) or not; every other fix changes direction / work day. */
export const PUNCH_FIXES = ["in", "out", "unmark", "prev", "next", "reset", "delete", "restore"] as const;
export type PunchFix = (typeof PUNCH_FIXES)[number];
export const isPunchFix = (v: unknown): v is PunchFix => PUNCH_FIXES.includes(v as PunchFix);

/**
 * The punch's new direction and work day after a fix. `day` is the work day the punch is listed on now, `cal` its
 * calendar date. A punch can sit only on its calendar date or the day before or after (null = not allowed).
 */
export function applyFix(
  fix: PunchFix, now: { direction: "in" | "out" | null; workDate: string | null }, day: string, cal: string,
): { direction: "in" | "out" | null; workDate: string | null } | null {
  const shift = (d: string, n: number) => {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  };
  switch (fix) {
    case "in": case "out": return { ...now, direction: fix };
    case "unmark": return { ...now, direction: null };
    case "reset": return { ...now, workDate: null };
    case "delete": case "restore": return { ...now };
    case "prev": case "next": {
      const to = shift(day, fix === "prev" ? -1 : 1);
      if (to < shift(cal, -1) || to > shift(cal, 1)) return null;
      return { ...now, workDate: to };
    }
  }
}
