-- CashBond returned to employees (Payroll → CashBond). The app also creates this table on first use.
create table if not exists cashbond_returns (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  amount numeric(12,2) not null check (amount > 0),
  returned_on date not null,
  note text,
  created_by uuid references accounts(id),
  created_at timestamptz not null default now()
);
create index if not exists cashbond_returns_employee on cashbond_returns (employee_id);
