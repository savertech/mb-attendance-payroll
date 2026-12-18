-- Employee profile details and editable stores/shifts.
alter table employees
  add column position text,
  add column phone text,
  add column email text,
  add column address text,
  add column birth_date date,
  add column emergency_contact text,
  add column emergency_phone text,
  add column separated_on date,
  add column notes text,
  add column updated_at timestamptz not null default now();

alter table shifts add column active boolean not null default true;
