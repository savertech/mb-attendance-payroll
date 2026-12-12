-- Settings → Holidays: a suggested holiday pay rate per holiday (still entered/approved on Payroll → Holiday pay)
-- and whether the holiday shows on the app calendars (Schedule, payroll cut-off page).
alter table holidays add column if not exists rate numeric(12,2);
alter table holidays add column if not exists rate_kind text not null default 'amount';
alter table holidays add column if not exists show_on_calendar boolean not null default true;
