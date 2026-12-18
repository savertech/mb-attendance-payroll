-- Holiday pay needs approval, like overtime (Payroll → Holiday pay). Until approved, a holiday is paid like a regular day.
-- The app also creates this table on first use.
create table if not exists holiday_pay_approvals (
  employee_id uuid not null references employees(id) on delete cascade,
  work_date date not null,
  status text not null check (status in ('approved','rejected')),
  decided_at timestamptz not null default now(),
  decided_by uuid references accounts(id),
  primary key (employee_id, work_date)
);
