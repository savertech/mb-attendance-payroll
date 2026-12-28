import { sql } from "./db";

// Same as supabase/migrations/0031_shift_night_diff.sql.
const SETUP = `
alter table shifts add column if not exists night_diff boolean not null default false;
alter table shifts add column if not exists night_diff_rate numeric(10,2) not null default 0;
`;

const g = globalThis as unknown as { __shiftNightDiffSetup?: Promise<unknown> };
/** Makes sure shifts have the night differential columns (tick box + ₱ per hour). */
export function ensureShiftNightDiff(): Promise<unknown> {
  g.__shiftNightDiffSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__shiftNightDiffSetup = undefined;
    throw e;
  });
  return g.__shiftNightDiffSetup;
}

/** ₱ per night hour for a shift: the amount when its Night differential box is ticked, else null (no night differential). */
export function nightDiffRateOf(on: boolean | null | undefined, rate: string | number | null | undefined): number | null {
  const n = Number(rate);
  return on && n > 0 ? n : null;
}
