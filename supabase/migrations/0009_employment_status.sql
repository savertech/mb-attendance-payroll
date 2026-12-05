-- Employment status (Regular, Probationary, Contractual, Part-time). The app also adds this column on first use.
alter table employees add column if not exists employment_status text;
