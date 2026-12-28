-- Settings → Rates: named pay rates (e.g. "Regular NCR", daily ₱645). They are the choices in the employee profile's
-- Rate type box; picking one fills the employee's rate. Employees keep rate_type and rate (payroll reads those), and
-- pay_rate_id says which named rate they follow. Changing a named rate's amount updates the employees linked to it.
-- The app also does all of this by itself (src/lib/pay-rates.ts).
create table if not exists pay_rates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  basis text not null check (basis in ('daily','hourly')),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create unique index if not exists pay_rates_name_key on pay_rates (lower(name));
alter table employees add column if not exists pay_rate_id uuid references pay_rates(id) on delete set null;

-- Start with one rate for each pay basis + amount employees already have, and link them to it.
insert into pay_rates (name, basis, amount)
select initcap(e.rate_type) || ' ₱' || to_char(e.rate, 'FM999,999,990.00'), e.rate_type, e.rate
from (select distinct rate_type, rate from employees where rate > 0) e
where not exists (select 1 from pay_rates)
on conflict do nothing;
update employees e set pay_rate_id = r.id from pay_rates r
where e.pay_rate_id is null and r.basis = e.rate_type and r.amount = e.rate;
