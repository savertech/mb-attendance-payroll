-- Half-day rule 2 (Settings → Stores & Shifts → Shifts → Half-day rule).
-- On shifts with half_day ticked, leaving more than half_day_undertime_minutes (default 210) before the shift end makes the
-- day a half day from the shift start to the half-day time in (default 1:00 PM). Late and undertime are counted against that
-- morning half, and the day pays half the daily rate. If the late rule (rule 1) also applies, rule 1 wins.
-- The app also adds this by itself (src/lib/half-day.ts).
alter table attendance_settings add column if not exists half_day_undertime_minutes int not null default 210;
