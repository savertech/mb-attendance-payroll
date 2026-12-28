-- Devices page: "Ask device to re-send punches" (ADMS commands) and a short log of what devices send.
-- The app also creates these by itself (src/lib/adms-commands.ts).
create table if not exists device_commands (
  id serial primary key,
  device_id uuid not null references devices(id) on delete cascade,
  command text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  done_at timestamptz,
  return_code text
);
create index if not exists device_commands_pending on device_commands (device_id) where sent_at is null;
create table if not exists device_traffic (
  id bigserial primary key,
  at timestamptz not null default now(),
  serial_no text,
  method text not null,
  path text not null,
  body text,
  reply text
);
create index if not exists device_traffic_at on device_traffic (at desc);
