-- Half-day rule 4 (Settings → Stores & Shifts → Shifts → Half-day rule): undertime half-day time out (default 12:00 PM).
-- An undertime half day (rule 2: leaving more than half_day_undertime_minutes before the shift end) needs a time out at or
-- after this time; the half day then runs from the shift start to this time (the late half-day time in is no longer used
-- for it). Leaving earlier is a normal day with undertime. The app also adds this by itself (src/lib/half-day.ts).
alter table attendance_settings add column if not exists half_day_time_out time not null default '12:00';
