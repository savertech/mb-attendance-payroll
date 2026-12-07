-- Separated / inactive employees must have a separation date (the app requires it from now on).
-- Fill it in for those saved without one: their last day with a time record, else the end of the last payroll
-- cutoff they were in, else the day their record was last changed. The app also does this by itself.
update employees e set separated_on = coalesce(
  (select max((p.punched_at at time zone 'Asia/Manila')::date) from punches p where p.employee_id = e.id),
  (select max(pp.period_end) from payroll_items i join payroll_periods pp on pp.id = i.period_id where i.employee_id = e.id),
  (e.updated_at at time zone 'Asia/Manila')::date)
where not e.active and e.separated_on is null;
