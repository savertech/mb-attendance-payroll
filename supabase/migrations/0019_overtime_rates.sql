-- Settings → Rates → Overtime rates: flat overtime pay per hour or per 30 minutes (whole blocks of approved overtime).
-- One rate can be the default; an employee can be given another on their profile. Replaces the 125% / rest day /
-- holiday overtime multipliers and the overtime night differential. The app also does this by itself (src/lib/pay-rates.ts).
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
alter table employees add column if not exists overtime_rate_id uuid references overtime_rates(id) on delete set null;
