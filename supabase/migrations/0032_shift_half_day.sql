-- Half-day rule (Settings → Stores & Shifts → Shifts).
-- Shifts with half_day ticked: arriving more than half_day_late_minutes after the shift start (default 150) makes the day a
-- half day. The half day starts at half_day_time_in (default 1:00 PM) and ends at the shift's normal end; late (after the store's
-- grace), undertime and overtime are counted against that half-day schedule, and the day pays half the daily rate.
-- Existing shifts start unticked = no half-day rule. The app also adds these by itself (src/lib/half-day.ts).
alter table shifts add column if not exists half_day boolean not null default false;
create table if not exists attendance_settings (
  id smallint primary key default 1 check (id = 1),
  auto_match_shift boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id)
);
alter table attendance_settings add column if not exists half_day_late_minutes int not null default 150;
alter table attendance_settings add column if not exists half_day_time_in time not null default '13:00';
alter table attendance_days add column if not exists half_day boolean not null default false;
