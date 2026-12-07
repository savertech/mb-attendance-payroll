// Named pay rates (Settings → Rates) and employees.pay_rate_id. Same as migration 0018, done by the app if it is missing.
import { sql } from "./db";

export interface PayRate { id: string; name: string; basis: "daily" | "hourly"; amount: string }

const SETUP = `
create table if not exists pay_rates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  basis text not null check (basis in ('daily','hourly')),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create unique index if not exists pay_rates_name_key on pay_rates (lower(name));
alter table employees add column if not exists pay_rate_id uuid references pay_rates(id) on delete set null;

-- Start with one rate for each pay basis + amount employees already have, and link them to it.
insert into pay_rates (name, basis, amount)
select initcap(e.rate_type) || ' ₱' || to_char(e.rate, 'FM999,999,990.00'), e.rate_type, e.rate
from (select distinct rate_type, rate from employees where rate > 0) e
where not exists (select 1 from pay_rates)
on conflict do nothing;
update employees e set pay_rate_id = r.id from pay_rates r
where e.pay_rate_id is null and r.basis = e.rate_type and r.amount = e.rate;`;

const g = globalThis as unknown as { __payRatesSetup?: Promise<unknown> };

export function ensurePayRates(): Promise<unknown> {
  g.__payRatesSetup ??= (async () => {
    const [{ ok }] = await sql<{ ok: boolean }[]>`
      select to_regclass('pay_rates') is not null and exists (
        select 1 from information_schema.columns where table_name = 'employees' and column_name = 'pay_rate_id') as ok`;
    if (ok) return;
    await sql.begin((tx) => tx.unsafe(SETUP));
  })().catch((e) => {
    g.__payRatesSetup = undefined;
    throw e;
  });
  return g.__payRatesSetup;
}

export async function loadPayRates(): Promise<PayRate[]> {
  await ensurePayRates();
  return sql<PayRate[]>`select id, name, basis, amount::text as amount from pay_rates order by name`;
}

// ---------- Overtime rates (migration 0019) ----------

export interface OvertimeRateRow { id: string; name: string; unit: "hour" | "30min"; amount: string; is_default: boolean }
export { OT_UNIT_LABEL } from "./rate-labels";

const OT_SETUP = `
create table if not exists overtime_rates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null check (unit in ('hour','30min')),
  amount numeric(12,2) not null check (amount > 0),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists overtime_rates_name_key on overtime_rates (lower(name));
create unique index if not exists overtime_rates_one_default on overtime_rates (is_default) where is_default;
alter table employees add column if not exists overtime_rate_id uuid references overtime_rates(id) on delete set null;`;

const go = globalThis as unknown as { __otRatesSetup?: Promise<unknown> };

export function ensureOvertimeRates(): Promise<unknown> {
  go.__otRatesSetup ??= (async () => {
    const [{ ok }] = await sql<{ ok: boolean }[]>`
      select to_regclass('overtime_rates') is not null and exists (
        select 1 from information_schema.columns where table_name = 'employees' and column_name = 'overtime_rate_id') as ok`;
    if (!ok) await sql.begin((tx) => tx.unsafe(OT_SETUP));
  })().catch((e) => {
    go.__otRatesSetup = undefined;
    throw e;
  });
  return go.__otRatesSetup;
}

export async function loadOvertimeRates(): Promise<OvertimeRateRow[]> {
  await ensureOvertimeRates();
  return sql<OvertimeRateRow[]>`select id, name, unit, amount::text as amount, is_default from overtime_rates order by is_default desc, name`;
}

/** The employee form's Rate type box sends a rate id, or custom-daily / custom-hourly for an amount typed by hand. */
export const CUSTOM_CHOICES = { "custom-daily": "daily", "custom-hourly": "hourly" } as const;
