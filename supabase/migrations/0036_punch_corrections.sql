-- Payroll → Time Record punch corrections: staff can move a punch to the work day before or after the one it was
-- read on (e.g. a straight duty's 4 AM time out that landed on the next day as a time in), and mark any punch as a
-- time in or a time out (punches.direction, 0030). Payroll and Time Record follow both. Blank = read automatically.
-- The app also adds these columns by itself.
alter table punches add column if not exists work_date date;
alter table punches add column if not exists corrected_by text;
alter table punches add column if not exists corrected_at timestamptz;
