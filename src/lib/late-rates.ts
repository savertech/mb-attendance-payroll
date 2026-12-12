import { sql } from "./db";

// Same as supabase/migrations/0028_late_rates.sql.
const SETUP = `
create table if not exists late_rates (
  id uuid primary key default gen_random_uuid(),
  amount_per_minute numeric(10,2) not null check (amount_per_minute > 0),
  all_stores boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists late_rates_one_all_stores on late_rates (all_stores) where all_stores;
create table if not exists late_rate_stores (
  store_id uuid primary key references stores(id) on delete cascade,
  late_rate_id uuid not null references late_rates(id) on delete cascade
);
create index if not exists late_rate_stores_rate_idx on late_rate_stores (late_rate_id);
`;

const g = globalThis as unknown as { __lateRatesSetup?: Promise<unknown> };
/** Makes sure the late_rates / late_rate_stores tables exist (Settings → Rates → Late Rate Deduction). */
export function ensureLateRates(): Promise<unknown> {
  g.__lateRatesSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__lateRatesSetup = undefined;
    throw e;
  });
  return g.__lateRatesSetup;
}

export interface LateRateTable {
  /** store id → peso amount per minute late. */
  byStore: Map<string, number>;
  /** The "All stores" entry's amount, used for stores not in another entry. */
  allStores: number | null;
}

/** Peso amount per minute late at a store, or null when the store has no late rate (the old formula applies). */
export function lateRateFor(t: LateRateTable, storeId: string): number | null {
  return t.byStore.get(storeId) ?? t.allStores;
}

export async function loadLateRates(): Promise<LateRateTable> {
  await ensureLateRates();
  const [rows, all] = await Promise.all([
    sql<{ store_id: string; amount: string }[]>`
      select s.store_id, r.amount_per_minute::text as amount from late_rate_stores s join late_rates r on r.id = s.late_rate_id`,
    sql<{ amount: string }[]>`select amount_per_minute::text as amount from late_rates where all_stores limit 1`,
  ]);
  return { byStore: new Map(rows.map((r) => [r.store_id, Number(r.amount)])), allStores: all[0] ? Number(all[0].amount) : null };
}

// ---------- Undertime Rate Deduction ----------

// Same as supabase/migrations/0029_undertime_rates.sql.
const UT_SETUP = `
create table if not exists undertime_rates (
  id uuid primary key default gen_random_uuid(),
  unit text not null check (unit in ('minute', 'hour')),
  amount numeric(10,2) not null check (amount > 0),
  all_stores boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists undertime_rates_one_all_stores on undertime_rates (all_stores) where all_stores;
create table if not exists undertime_rate_stores (
  store_id uuid primary key references stores(id) on delete cascade,
  undertime_rate_id uuid not null references undertime_rates(id) on delete cascade
);
create index if not exists undertime_rate_stores_rate_idx on undertime_rate_stores (undertime_rate_id);
`;

const gu = globalThis as unknown as { __undertimeRatesSetup?: Promise<unknown> };
/** Makes sure the undertime_rates / undertime_rate_stores tables exist (Settings → Rates → Undertime Rate Deduction). */
export function ensureUndertimeRates(): Promise<unknown> {
  gu.__undertimeRatesSetup ??= sql.unsafe(UT_SETUP).catch((e) => {
    gu.__undertimeRatesSetup = undefined;
    throw e;
  });
  return gu.__undertimeRatesSetup;
}

export type UndertimeUnit = "minute" | "hour";
export interface UndertimeRate { unit: UndertimeUnit; amount: number }
export interface UndertimeRateTable { byStore: Map<string, UndertimeRate>; allStores: UndertimeRate | null }

/** The store's undertime rate, or null when it has none (the old formula applies). */
export function undertimeRateFor(t: UndertimeRateTable, storeId: string): UndertimeRate | null {
  return t.byStore.get(storeId) ?? t.allStores;
}

/** Peso deducted per minute of undertime. Per hour is prorated: amount ÷ 60 for each minute. */
export function undertimePerMinute(r: UndertimeRate): number {
  return r.unit === "hour" ? r.amount / 60 : r.amount;
}

export async function loadUndertimeRates(): Promise<UndertimeRateTable> {
  await ensureUndertimeRates();
  const [rows, all] = await Promise.all([
    sql<{ store_id: string; unit: UndertimeUnit; amount: string }[]>`
      select s.store_id, r.unit, r.amount::text from undertime_rate_stores s join undertime_rates r on r.id = s.undertime_rate_id`,
    sql<{ unit: UndertimeUnit; amount: string }[]>`select unit, amount::text from undertime_rates where all_stores limit 1`,
  ]);
  return {
    byStore: new Map(rows.map((r) => [r.store_id, { unit: r.unit, amount: Number(r.amount) }])),
    allStores: all[0] ? { unit: all[0].unit, amount: Number(all[0].amount) } : null,
  };
}
