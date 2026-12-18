-- Night differential per shift (Settings → Stores & Shifts → Shifts).
-- Payroll pays night differential only for shifts with night_diff ticked: night_diff_rate (₱ per hour) x the minutes
-- worked within that shift between 10 PM and 6 AM. Existing shifts start unticked = no night differential.
-- The app also adds these columns by itself (src/lib/shift-night-diff.ts).
alter table shifts add column if not exists night_diff boolean not null default false;
alter table shifts add column if not exists night_diff_rate numeric(10,2) not null default 0;
