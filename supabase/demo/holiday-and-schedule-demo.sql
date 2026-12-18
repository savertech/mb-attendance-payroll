-- DEMO DATA for testing Holiday pay approvals and the payroll Schedule check. Do not run on real data you care about.
-- Adds clock-ins (marked note = 'DEMO-TEST') inside the newest DRAFT payroll cut-off:
--   1. Up to 3 employees working each holiday in that cut-off  -> Payroll → Holiday pay rows to approve
--   2. 2 opening-shift employees clocking closing-shift hours (last day of the cut-off) -> "time in/out match Closing" warning
--   3. 2 employees clocking in and out on their scheduled day off -> "scheduled day off" warning
-- Then open that cut-off and press Recompute payroll. Running it again adds nothing while the demo is still there.
-- To remove it again, run supabase/demo/remove-demo.sql.

with p as (
  select period_start, period_end from payroll_periods where status = 'draft' order by period_start desc limit 1
),
busy as (  -- days an employee already has clock-ins (left alone)
  select distinct employee_id, (punched_at at time zone 'Asia/Manila')::date as d from punches
),
early as (  -- employees on an early shift (opening), with their work days
  select e.id, coalesce(e.device_user_id, e.employee_no) as uid, e.rest_days, s.start_time, s.end_time,
         row_number() over (order by e.employee_no) as n
  from employees e join shifts s on s.id = e.shift_id
  where e.active and s.start_time < time '10:00' and s.end_time > s.start_time
),
late_shift as (  -- the latest same-day shift (closing)
  select start_time, end_time from shifts where active and end_time > start_time and start_time >= time '12:00'
  order by start_time desc limit 1
),
hol as (
  select distinct h.holiday_date as d, row_number() over (order by h.holiday_date) as hn
  from holidays h, p where h.holiday_date between p.period_start and p.period_end and h.store_id is null
),
-- 1. Holiday work: 3 employees per holiday (max 2 holidays), not on their rest day.
holiday_work as (
  select x.id, x.uid, hol.d, x.start_time as t1, x.end_time as t2
  from hol
  cross join lateral (
    select * from early where not (extract(dow from hol.d)::int = any(early.rest_days))
      and not exists (select 1 from busy b where b.employee_id = early.id and b.d = hol.d)
    order by n offset (hol.hn - 1) * 3 limit 3
  ) x
  where hol.hn <= 2
),
-- 2. Wrong shift: 2 opening employees clock closing hours on the last plain day of the cut-off (usually no clock-ins yet).
plain_day as (
  select gs.day::date as d from p, generate_series(p.period_start, p.period_end, interval '1 day') gs(day)
  where gs.day::date not in (select hol.d from hol) order by gs.day desc limit 1
),
wrong_shift as (
  select x.id, x.uid, plain_day.d, l.start_time as t1, l.end_time as t2
  from plain_day, late_shift l,
  lateral (select * from early where not (extract(dow from plain_day.d)::int = any(early.rest_days))
             and not exists (select 1 from busy b where b.employee_id = early.id and b.d = plain_day.d)
           order by n offset 6 limit 2) x
),
-- 3. Day off worked: 2 employees clock their usual shift on their first rest day in the cut-off.
day_off as (
  select x.id, x.uid, r.d, x.start_time as t1, x.end_time as t2
  from (select * from early order by n offset 8 limit 2) x, p
  cross join lateral (
    select gs.day::date as d from generate_series(p.period_start, p.period_end, interval '1 day') gs(day)
    where extract(dow from gs.day)::int = any(x.rest_days) and gs.day::date not in (select hol.d from hol)
      and not exists (select 1 from busy b where b.employee_id = x.id and b.d = gs.day::date)
    order by gs.day limit 1
  ) r
),
all_days as (
  select * from holiday_work union all select * from wrong_shift union all select * from day_off
)
insert into punches (employee_id, device_user_id, punched_at, method, source, note)
select a.id, a.uid, ((a.d + t.t) at time zone 'Asia/Manila') + t.adj, 'demo', 'manual', 'DEMO-TEST'
from all_days a
cross join lateral (values (a.t1, interval '-3 minutes'), (a.t2, interval '4 minutes')) t(t, adj)
where not exists (select 1 from punches where note = 'DEMO-TEST')  -- already added: run remove-demo.sql first to redo
on conflict (device_user_id, punched_at) do nothing;

-- What was added:
select e.employee_no, e.first_name || ' ' || e.last_name as employee, (p.punched_at at time zone 'Asia/Manila')::date as day,
       string_agg(to_char(p.punched_at at time zone 'Asia/Manila', 'HH24:MI'), ' / ' order by p.punched_at) as times
from punches p join employees e on e.id = p.employee_id
where p.note = 'DEMO-TEST' group by 1, 2, 3 order by 3, 1;
