-- Payroll cut-off rules (Settings → Payroll Cut-off). One row. The app also creates this table on first save.
create table if not exists payroll_cutoff_settings (
  id smallint primary key default 1 check (id = 1),
  first_start_day smallint not null default 1,
  first_end_day smallint not null default 15,
  pay1_day smallint not null default 15,
  pay1_next_month boolean not null default false,
  pay2_day smallint not null default 30,
  pay2_next_month boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id)
);
