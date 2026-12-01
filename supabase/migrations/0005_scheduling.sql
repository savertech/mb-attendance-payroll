-- Staff scheduling: supervisors build weekly rosters for their stores.
alter table accounts drop constraint accounts_role_check;
alter table accounts add constraint accounts_role_check check (role in ('admin', 'user', 'supervisor'));

-- Stores a supervisor may schedule (admins and users can schedule every store).
create table account_stores (
  account_id uuid not null references accounts(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  primary key (account_id, store_id)
);
alter table account_stores enable row level security;

alter table schedule_overrides
  add column note text,
  add column updated_by text,
  add column updated_at timestamptz not null default now();
create index schedule_overrides_date on schedule_overrides (work_date);
