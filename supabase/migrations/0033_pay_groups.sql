-- Pay groups (Settings → Pay Groups): each group has its own cut-off days and pay days, semi-monthly or weekly.
-- A store can be put in a group, and an employee can be put in another group than their store's.
-- The existing cut-off settings become the default group "Standard", so nothing changes for anyone until a group is added.
-- The app runs the same steps on start (src/lib/pay-groups.ts).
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

create table if not exists pay_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null default 'semi_monthly' check (kind in ('semi_monthly', 'weekly')),
  first_start_day smallint not null default 1,
  first_end_day smallint not null default 15,
  pay1_day smallint not null default 15,
  pay1_next_month boolean not null default false,
  pay2_day smallint not null default 30,
  pay2_next_month boolean not null default false,
  week_start_day smallint not null default 1 check (week_start_day between 0 and 6),
  pay_weekday smallint not null default 6 check (pay_weekday between 0 and 6),
  pay_weeks_later smallint not null default 0 check (pay_weeks_later between 0 and 2),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id)
);
create unique index if not exists pay_groups_one_default on pay_groups (is_default) where is_default;

insert into pay_groups (name, first_start_day, first_end_day, pay1_day, pay1_next_month, pay2_day, pay2_next_month, is_default)
select 'Standard', coalesce(c.first_start_day, 1), coalesce(c.first_end_day, 15), coalesce(c.pay1_day, 15),
       coalesce(c.pay1_next_month, false), coalesce(c.pay2_day, 30), coalesce(c.pay2_next_month, false), true
from (select 1) one left join payroll_cutoff_settings c on c.id = 1
where not exists (select 1 from pay_groups);

alter table stores add column if not exists pay_group_id uuid references pay_groups(id);
alter table employees add column if not exists pay_group_id uuid references pay_groups(id);
alter table payroll_periods add column if not exists pay_group_id uuid references pay_groups(id);
update payroll_periods set pay_group_id = (select id from pay_groups where is_default) where pay_group_id is null;
alter table payroll_periods alter column pay_group_id set not null;
alter table payroll_periods drop constraint if exists payroll_periods_period_start_period_end_key;
create unique index if not exists payroll_periods_group_dates on payroll_periods (pay_group_id, period_start, period_end);
