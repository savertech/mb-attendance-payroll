-- Removes the demo clock-ins added by holiday-and-schedule-demo.sql, and any holiday pay decisions made on those days.
-- Afterwards, press Recompute payroll on that cut-off.
do $$
begin
  if to_regclass('public.holiday_pay_approvals') is not null then
    delete from holiday_pay_approvals a
    using punches p
    where p.note = 'DEMO-TEST' and a.employee_id = p.employee_id
      and a.work_date = (p.punched_at at time zone 'Asia/Manila')::date;
  end if;
  delete from punches where note = 'DEMO-TEST';
end $$;
select count(*) as demo_clock_ins_left from punches where note = 'DEMO-TEST';
