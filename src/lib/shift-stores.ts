import { sql } from "./db";

// Same as supabase/migrations/0026_shift_stores.sql.
const SETUP = `
create table if not exists shift_stores (
  shift_id uuid not null references shifts(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  primary key (shift_id, store_id)
);
create index if not exists shift_stores_store_idx on shift_stores (store_id);
`;

const g = globalThis as unknown as { __shiftStoresSetup?: Promise<unknown> };
/** Makes sure the shift_stores table exists (which stores each shift applies to). */
export function ensureShiftStores(): Promise<unknown> {
  g.__shiftStoresSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__shiftStoresSetup = undefined;
    throw e;
  });
  return g.__shiftStoresSetup;
}

/** shift id → the store ids it is limited to. Shifts missing from the map apply to all stores. */
export async function loadShiftStores(): Promise<Map<string, string[]>> {
  await ensureShiftStores();
  const rows = await sql<{ shift_id: string; store_id: string }[]>`select shift_id, store_id from shift_stores`;
  const m = new Map<string, string[]>();
  for (const r of rows) m.set(r.shift_id, [...(m.get(r.shift_id) ?? []), r.store_id]);
  return m;
}

/** True when the shift can be used at the store: it has no store limits, or the store is one of them. */
export function shiftAppliesTo(limits: Map<string, string[]>, shiftId: string, storeId: string): boolean {
  const l = limits.get(shiftId);
  return !l || l.length === 0 || l.includes(storeId);
}
