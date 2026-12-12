-- Holiday pay is entered by payroll staff per employee-day (no automatic holiday rate). The app also adds this itself.
alter table holiday_pay_approvals add column if not exists amount numeric(12,2) not null default 0;
