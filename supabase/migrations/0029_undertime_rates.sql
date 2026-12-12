-- Undertime Rate Deduction (Settings → Rates): a peso amount per minute or per hour of undertime, per store.
-- Per hour is prorated by the minute (amount ÷ 60 for each minute short). Undertime has no grace.
-- A store can be in only one entry; one entry may be "All stores" (every store not in another entry, including new ones).
-- Stores with no undertime rate keep the old formula. The app also creates these tables by itself.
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
