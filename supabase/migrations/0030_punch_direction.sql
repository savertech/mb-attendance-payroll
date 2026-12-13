-- Manual Time Entry: staff say whether an entry is a time in (first punch) or a time out (last punch).
-- Payroll, reports and the dashboard use it instead of guessing from the order of punches.
-- Older entries and device / kiosk / import punches stay blank and are read by order as before.
-- The app also adds this column by itself.
alter table punches add column if not exists direction text check (direction in ('in', 'out'));
