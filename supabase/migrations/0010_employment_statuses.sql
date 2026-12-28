-- List of employment statuses managed under Settings → Employment Status. The app also creates it on first use.
create table if not exists employment_statuses (name text primary key, created_at timestamptz not null default now());
insert into employment_statuses (name) values ('Regular'), ('Probationary'), ('Contractual'), ('Part-time') on conflict do nothing;
