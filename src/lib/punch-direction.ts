import { sql } from "./db";
import type { PunchMarks } from "./attendance";

// Same as supabase/migrations/0030_punch_direction.sql.
const SETUP = `alter table punches add column if not exists direction text check (direction in ('in', 'out'));`;

const g = globalThis as unknown as { __punchDirectionSetup?: Promise<unknown> };
/** Makes sure punches.direction exists: "in" / "out" chosen by staff on Manual Time Entry, blank for every other punch. */
export function ensurePunchDirection(): Promise<unknown> {
  g.__punchDirectionSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__punchDirectionSetup = undefined;
    throw e;
  });
  return g.__punchDirectionSetup;
}

export type PunchDirection = "in" | "out";
export const isPunchDirection = (v: unknown): v is PunchDirection => v === "in" || v === "out";
export const DIRECTION_LABEL: Record<PunchDirection, string> = { in: "Time in / first punch", out: "Time out / last punch" };

/** Marks for computeDay and friends from loaded punch rows (rows without a direction are left out). */
export function marksFrom(rows: readonly { punched_at: Date; direction?: string | null }[]): Map<number, PunchDirection> {
  const m = new Map<number, PunchDirection>();
  for (const r of rows) if (isPunchDirection(r.direction)) m.set(new Date(r.punched_at).getTime(), r.direction);
  return m;
}
export type { PunchMarks };
