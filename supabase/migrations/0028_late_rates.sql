-- Late Rate Deduction (Settings → Rates): a peso amount deducted per minute late, per store.
-- A store can be in only one entry (store_id is the key of late_rate_stores).
-- One entry may be "All stores": it covers every store that is not in another entry, including stores added later.
-- Stores with no late rate keep the old formula (minutes late x daily rate ÷ paid minutes of the shift, or hourly rate ÷ 60).
-- The app also creates these tables by itself.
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
