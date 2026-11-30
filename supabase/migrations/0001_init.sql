-- MB Attendance & Payroll: initial schema (Supabase / Postgres)
-- All business dates are Asia/Manila.

create extension if not exists pgcrypto;

-- ---------- Organization ----------
create table stores (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  area text,
  address text,
  grace_minutes int not null default 15,
  min_overtime_minutes int not null default 30,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table shifts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_time time not null,
  end_time time not null,          -- end <= start means the shift ends next day
  break_minutes int not null default 60
);

create table employees (
  id uuid primary key default gen_random_uuid(),
  employee_no text unique not null,
  device_user_id text,             -- the enrolment ID used on biometric terminals
  first_name text not null,
  last_name text not null,
  store_id uuid not null references stores(id),
  shift_id uuid references shifts(id),
  rest_days int[] not null default '{0}',   -- 0 = Sunday ... 6 = Saturday
  rate_type text not null check (rate_type in ('hourly','daily')),
  rate numeric(12,2) not null check (rate >= 0),
  hours_per_day numeric(4,2) not null default 8,
  minimum_wage_earner boolean not null default false,
  sss_no text, philhealth_no text, pagibig_no text, tin text,
  active boolean not null default true,
  hired_on date,
  created_at timestamptz not null default now()
);
create unique index employees_device_user_id on employees(device_user_id) where device_user_id is not null;

-- Per-day schedule overrides (shift swaps, day off changes).
create table schedule_overrides (
  employee_id uuid references employees(id) on delete cascade,
  work_date date not null,
  shift_id uuid references shifts(id),  -- null = day off
  primary key (employee_id, work_date)
);

-- ---------- Device-agnostic punch ingestion ----------
create table devices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id),
  serial_no text unique not null,
  vendor text,                       -- e.g. zkteco, hikvision, manual
  model text,
  api_key_hash text,                 -- devices/agents authenticate with a per-device key
  last_seen_at timestamptz
);

create table punches (
  id bigint generated always as identity primary key,
  device_id uuid references devices(id),
  employee_id uuid references employees(id),
  device_user_id text not null,
  punched_at timestamptz not null,
  method text,                       -- face, fingerprint, card, manual
  source text not null default 'device' check (source in ('device','manual','import')),
  note text,                         -- required reason for manual punches
  created_by uuid,                   -- admin user for manual punches
  received_at timestamptz not null default now(),
  unique (device_user_id, punched_at) -- devices resend on reconnect; this makes ingestion idempotent
);
create index punches_employee_time on punches(employee_id, punched_at);

-- ---------- Computed attendance ----------
create table attendance_days (
  employee_id uuid references employees(id) on delete cascade,
  work_date date not null,
  store_id uuid not null references stores(id),
  status text not null check (status in ('present','absent','incomplete','day_off','leave')),
  time_in timestamptz,
  time_out timestamptz,
  scheduled_minutes int not null default 0,
  regular_minutes int not null default 0,
  late_minutes int not null default 0,
  undertime_minutes int not null default 0,
  overtime_claimable_minutes int not null default 0,
  overtime_approved_minutes int not null default 0,
  night_diff_minutes int not null default 0,
  overtime_night_diff_minutes int not null default 0,
  computed_at timestamptz not null default now(),
  primary key (employee_id, work_date)
);

create table overtime_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  work_date date not null,
  minutes int not null check (minutes > 0),
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid,
  decided_at timestamptz,
  unique (employee_id, work_date)
);

create table holidays (
  holiday_date date not null,
  name text not null,
  kind text not null check (kind in ('regular_holiday','special','double_holiday')),
  store_id uuid references stores(id),   -- null = nationwide; set for local holidays
  primary key (holiday_date, name)
);

-- ---------- Payroll ----------
create table payroll_periods (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  period_end date not null,
  pay_date date not null,
  cutoff smallint not null check (cutoff in (1,2)),
  status text not null default 'draft' check (status in ('draft','finalized','paid')),
  unique (period_start, period_end)
);

create table cash_advances (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  granted_on date not null,
  amount numeric(12,2) not null check (amount > 0),
  installment numeric(12,2) not null check (installment > 0),
  balance numeric(12,2) not null,
  note text,
  status text not null default 'active' check (status in ('active','paid','cancelled'))
);

create table deduction_types (
  id uuid primary key default gen_random_uuid(),
  name text unique not null          -- e.g. Uniform, Shortage, Loan, Breakage
);

-- Recurring or one-off other deductions for an employee.
create table employee_deductions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  deduction_type_id uuid not null references deduction_types(id),
  amount numeric(12,2) not null check (amount > 0),
  recurring boolean not null default false,
  period_id uuid references payroll_periods(id), -- for one-off deductions
  active boolean not null default true
);

create table payroll_items (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references payroll_periods(id) on delete cascade,
  employee_id uuid not null references employees(id),
  store_id uuid not null references stores(id),
  days_present numeric(5,2), regular_hours numeric(7,2), late_minutes int, undertime_minutes int, overtime_hours numeric(7,2),
  basic_pay numeric(12,2), late_undertime_deduction numeric(12,2), premium_pay numeric(12,2),
  holiday_pay numeric(12,2), overtime_pay numeric(12,2), night_diff_pay numeric(12,2), gross_pay numeric(12,2),
  sss_ee numeric(12,2), sss_er numeric(12,2), philhealth_ee numeric(12,2), philhealth_er numeric(12,2),
  pagibig_ee numeric(12,2), pagibig_er numeric(12,2), withholding_tax numeric(12,2),
  cash_advance_total numeric(12,2), other_deductions_total numeric(12,2),
  total_deductions numeric(12,2), net_pay numeric(12,2),
  details jsonb not null default '{}',   -- line items and warnings
  unique (period_id, employee_id)
);

create table cash_advance_payments (
  cash_advance_id uuid references cash_advances(id),
  payroll_item_id uuid references payroll_items(id) on delete cascade,
  amount numeric(12,2) not null,
  primary key (cash_advance_id, payroll_item_id)
);

-- Contribution and tax tables, editable without a code change.
create table contribution_settings (
  key text primary key,                  -- sss, philhealth, pagibig, tax_semi_monthly
  effective_from date not null,
  config jsonb not null
);

-- ---------- Dashboard: who is on duty now ----------
create view on_duty_now as
select distinct on (e.id)
  e.id as employee_id, e.first_name, e.last_name, e.store_id, s.name as store_name,
  p.punched_at as last_punch
from employees e
join stores s on s.id = e.store_id
join punches p on p.employee_id = e.id and p.punched_at > now() - interval '20 hours'
where e.active
order by e.id, p.punched_at desc;
-- An employee is on duty when their punches in that window are odd in number (in without out);
-- the app layer applies that rule with the shift windows from src/lib/attendance.ts.

-- ---------- Access ----------
-- Admin dashboard users: owner sees all; store managers see their store.
create table app_users (
  user_id uuid primary key,              -- auth.users.id
  role text not null check (role in ('owner','manager','payroll')),
  store_id uuid references stores(id)    -- for managers
);

alter table stores enable row level security;
alter table employees enable row level security;
alter table punches enable row level security;
alter table attendance_days enable row level security;
alter table payroll_items enable row level security;
alter table cash_advances enable row level security;
-- Policies are added in 0002 once the auth flow is wired; until then only the service role can read/write.
