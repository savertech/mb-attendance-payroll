-- Each Rate type (Settings → Rates) can be linked to an overtime rate. Employees on a Rate type get its overtime rate;
-- blank = no overtime pay. Employees on a custom amount pick their overtime rate on their profile (blank = none).
-- The "default overtime rate" is no longer used: existing rates and custom employees are linked to the old default once,
-- so nobody's overtime changes. The app also does this by itself (src/lib/pay-rates.ts).
alter table pay_rates add column if not exists overtime_rate_id uuid references overtime_rates(id) on delete set null;
update pay_rates set overtime_rate_id = (select id from overtime_rates where is_default limit 1) where overtime_rate_id is null;
update employees set overtime_rate_id = (select id from overtime_rates where is_default limit 1)
where pay_rate_id is null and overtime_rate_id is null;
update overtime_rates set is_default = false where is_default;
