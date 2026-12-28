-- Manual attendance until biometric devices arrive: store kiosk (employee ID + PIN) and admin time entry.
alter table employees
  add column pin_hash text,
  add column pin_failed_count int not null default 0,
  add column pin_locked_until timestamptz;

alter table punches drop constraint punches_source_check;
alter table punches add constraint punches_source_check check (source in ('device', 'kiosk', 'manual', 'import'));
