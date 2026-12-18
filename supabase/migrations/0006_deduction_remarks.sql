-- Payroll > Deductions: remarks per deduction, and the cutoff it applies to by date
-- (so a deduction can be entered before that cutoff's payroll is opened).
alter table employee_deductions
  add column if not exists remarks text,
  add column if not exists cutoff_start date,          -- one-off: the cutoff it applies to; recurring: first cutoff (null = from the start)
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists created_by uuid references accounts(id) on delete set null,
  add column if not exists updated_at timestamptz;

update employee_deductions d set cutoff_start = p.period_start
from payroll_periods p where p.id = d.period_id and d.cutoff_start is null;

create index if not exists employee_deductions_cutoff on employee_deductions (cutoff_start);
create index if not exists employee_deductions_employee on employee_deductions (employee_id);
