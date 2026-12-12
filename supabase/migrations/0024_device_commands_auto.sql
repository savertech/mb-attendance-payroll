-- Automatic catch-up: the app asks each network device for recent punches by itself (src/lib/adms-commands.ts).
-- The app also adds this column by itself.
alter table device_commands add column if not exists auto boolean not null default false;
