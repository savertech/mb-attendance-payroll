-- Demo data: 15 stores, 80 employees, and punches for today (Manila time). Do not run in production.
insert into shifts (name, start_time, end_time, break_minutes) values
  ('Opening', '07:00', '16:00', 60), ('Mid', '10:00', '19:00', 60), ('Closing', '13:00', '22:00', 60);

insert into stores (code, name, area)
select 'S' || lpad(i::text, 2, '0'), 'MB ' || area, area
from unnest(array['Quezon City','Makati','Pasig','Taguig','Caloocan','Antipolo','Cavite','Laguna',
                  'Pampanga','Batangas','Cebu','Mandaue','Davao','Iloilo','Bacolod']) with ordinality as t(area, i);

-- One terminal per store; demo key for every device is "demo-key".
insert into devices (store_id, serial_no, vendor, model, api_key_hash)
select id, 'DEMO-' || code, 'demo', 'demo', encode(digest('demo-key', 'sha256'), 'hex') from stores;

with names as (
  -- The name pattern repeats every 48 employees, so employees 49-80 take first names from a second list (all names unique).
  select n, case when n <= 48
              then (array['Juan','Maria','Jose','Ana','Mark','Kristine','John','Angelica','Paolo','Rhea','Carlo','Joy','Miguel','Liza','Ramon','Grace'])[1 + (n * 7) % 16]
              else (array['Bea','Carmela','Dennis','Elena','Francis','Gina','Hector','Iris','Jerome','Karen','Leo','Mylene','Noel','Olivia','Rafael','Sheila'])[1 + (n * 7) % 16]
            end as fn,
            (array['Dela Cruz','Santos','Reyes','Garcia','Mendoza','Torres','Flores','Villanueva','Ramos','Aquino','Castillo','Bautista'])[1 + (n * 5) % 12] as ln
  from generate_series(1, 80) n
), st as (select id, row_number() over (order by code) as rn from stores),
   sh as (select id, row_number() over (order by start_time) as rn from shifts)
insert into employees (employee_no, device_user_id, first_name, last_name, store_id, shift_id, rest_days, rate_type, rate)
select 'E' || lpad(n::text, 4, '0'), (1000 + n)::text, fn, ln,
       (select id from st where rn = 1 + (n - 1) % 15),
       (select id from sh where rn = 1 + n % 3),
       array[(n % 7)],
       case when n % 5 = 0 then 'hourly' else 'daily' end,
       case when n % 5 = 0 then 81 else 645 end
from names;

-- Punches for the last 14 days and today: most on time, some late, some absent, a few with overtime.
with days as (select ((now() at time zone 'Asia/Manila')::date - k) as d, k from generate_series(0, 14) k),
emp as (
  select e.id, e.device_user_id, e.store_id, e.rest_days, s.start_time, s.end_time,
         row_number() over (order by e.employee_no) as n
  from employees e join shifts s on s.id = e.shift_id
),
plan as (
  select emp.*, days.d,
         ((days.d + emp.start_time) at time zone 'Asia/Manila')
           + make_interval(mins => (case when (n + k) % 9 = 0 then 25 + (n + k) % 20 else -((n + k) % 12) end)::int) as t_in,
         ((days.d + emp.end_time) at time zone 'Asia/Manila')
           + make_interval(mins => (case when (n + k) % 11 = 0 then 90 else (n + k) % 15 end)::int) as t_out
  from emp, days
  where not (extract(dow from days.d)::int = any(emp.rest_days)) and (n + k * 3) % 13 <> 0
)
insert into punches (device_id, employee_id, device_user_id, punched_at, method)
select d.id, p.id, p.device_user_id, x.t, 'face'
from plan p
join devices d on d.store_id = p.store_id
cross join lateral (values (p.t_in), (p.t_out)) x(t)
where x.t <= now();

-- National holidays (verify each year against the official proclamation).
insert into holidays (holiday_date, name, kind) values
  ('2026-11-30', 'Bonifacio Day', 'regular_holiday'),
  ('2026-12-08', 'Feast of the Immaculate Conception', 'special'),
  ('2026-12-24', 'Christmas Eve', 'special'),
  ('2026-12-25', 'Christmas Day', 'regular_holiday'),
  ('2026-12-30', 'Rizal Day', 'regular_holiday'),
  ('2026-12-31', 'Last Day of the Year', 'special');

insert into deduction_types (name) values ('Uniform'), ('Cash shortage'), ('Breakage'), ('Company loan');

-- A few demo cash advances and deductions.
insert into cash_advances (employee_id, granted_on, amount, installment, balance, note)
select id, (now() at time zone 'Asia/Manila')::date - 20, 3000, 1000, 3000, 'Demo advance'
from employees where employee_no in ('E0002', 'E0010', 'E0025');
insert into employee_deductions (employee_id, deduction_type_id, amount, recurring)
select e.id, t.id, 150, true from employees e, deduction_types t where e.employee_no in ('E0003', 'E0004') and t.name = 'Uniform';
