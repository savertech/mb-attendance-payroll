-- Attendance options (Settings → Stores & shifts). One row. The app also creates this table on first save.
create table if not exists attendance_settings (
  id smallint primary key default 1 check (id = 1),
  auto_match_shift boolean not null default false,  -- count a day against the shift the punches match, not the scheduled one
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id)
);
