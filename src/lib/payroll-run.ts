// Builds attendance and payroll for one period from the database.
import { ensureCashAdvanceOverride, installmentFor, oneTimeApplies } from "./cash-advance-override";
import type { TransactionSql } from "postgres";
import { sql } from "./db";
import { computeDay, dropRepeatPunches, matchShift, type Shift } from "./attendance";
import { ensurePunchDirection, marksFrom } from "./punch-direction";
import { daysFrom, ensurePunchCorrections } from "./punch-corrections";
import { EMPLOYEE_PAY_GROUP, ensurePayGroups } from "./pay-groups";
import { loadActiveShifts, loadAutoMatchShift } from "./attendance-settings";
import { ensureShiftNightDiff, nightDiffRateOf } from "./shift-night-diff";
import { ensureHalfDay, halfDayOf, loadHalfDayRule } from "./half-day";
import { loadHolidayDecisions } from "./holiday-pay";
import { computePayroll, effectiveHoursPerDay, type DayType, type PayDay } from "./payroll";
import { datesBetween, dayOfWeek } from "./periods";
import { EMPLOYEE_OT_JOIN, ensureOvertimeRates } from "./pay-rates";
import { ensureSeparationDates } from "./separation";
import { lateRateFor, loadLateRates, loadUndertimeRates, undertimePerMinute, undertimeRateFor } from "./late-rates";
import { addDays, loadShiftOn, punchesOfWorkDay } from "./work-day";
import { diffPayroll, type DaySnapshot, type ItemSnapshot, type PayrollChanges } from "./payroll-changes";

const hhmm = (t: string) => t.slice(0, 5);

interface PeriodRow {
  id: string;
  period_start: string;
  period_end: string;
  cutoff: 1 | 2;
  status: string;
  pay_group_id: string;
  pay_group_name: string;
  weekly: boolean;
}

export async function getPeriod(id: string) {
  await ensurePayGroups();
  const [p] = await sql<PeriodRow[]>`
    select p.id, p.period_start::text, p.period_end::text, p.cutoff, p.status, p.pay_group_id, g.name as pay_group_name, g.kind = 'weekly' as weekly
    from payroll_periods p join pay_groups g on g.id = p.pay_group_id where p.id = ${id}`;
  return p;
}

/**
 * Other deductions for a period: one-offs whose cut-off starts inside this period, plus recurring ones that started by
 * its end. Dates rather than exact cut-off starts, because pay groups can have other cut-off days than the deduction's.
 */
export function otherDeductionsFor(period: Pick<PeriodRow, "id" | "period_start" | "period_end">, opts: { stoppedAfterwards?: boolean } = {}) {
  // stoppedAfterwards: also count repeating deductions that were stopped after this period ended (they applied to it).
  return sql<{ employee_id: string; name: string; amount: string; remarks: string | null }[]>`
    select d.employee_id, t.name, d.amount::text, d.remarks from employee_deductions d join deduction_types t on t.id = d.deduction_type_id
    where (d.active ${opts.stoppedAfterwards ? sql`or (d.recurring and d.updated_at >= (${period.period_end}::date + 1)::timestamp at time zone 'Asia/Manila')` : sql``}) and (
      (d.recurring and (d.cutoff_start is null or d.cutoff_start <= ${period.period_end}::date))
      or (not d.recurring and (d.cutoff_start between ${period.period_start}::date and ${period.period_end}::date or d.period_id = ${period.id})))
    order by d.created_at`;
}

/**
 * Employees whose computed payroll no longer matches the deductions on file for this period
 * (a deduction was added, edited or removed after the last compute).
 */
export async function staleDeductions(periodId: string): Promise<string[]> {
  const period = await getPeriod(periodId);
  if (!period) return [];
  const [items, current] = await Promise.all([
    sql<{ employee_id: string; name: string; details: { otherDeductions?: { label: string; amount: number; remarks?: string }[] } }[]>`
      select i.employee_id, e.first_name || ' ' || e.last_name as name, i.details
      from payroll_items i join employees e on e.id = i.employee_id where i.period_id = ${periodId}`,
    otherDeductionsFor(period, { stoppedAfterwards: period.status !== "draft" }),
  ]);
  if (items.length === 0) return [];
  // Compare type, amount and remarks, so edits that keep the total the same are caught too.
  const sig = (xs: { label: string; amount: number; remarks?: string | null }[]) =>
    xs.map((x) => `${x.label}|${Number(x.amount).toFixed(2)}|${x.remarks ?? ""}`).sort().join("\n");
  const want = new Map<string, { label: string; amount: number; remarks: string | null }[]>();
  for (const d of current) {
    const list = want.get(d.employee_id) ?? [];
    list.push({ label: d.name, amount: Number(d.amount), remarks: d.remarks });
    want.set(d.employee_id, list);
  }
  return items
    .filter((i) => sig(i.details.otherDeductions ?? []) !== sig(want.get(i.employee_id) ?? []))
    .map((i) => i.name);
}

export type DayRow = Record<string, unknown> & { employee_id: string; work_date: string };
export type ItemRow = Record<string, unknown> & { employee_id: string; details: Record<string, unknown> };

/** (Re)compute attendance_days and payroll_items for a draft period. */
export async function runPayroll(periodId: string): Promise<{ employees: number; warnings: number }> {
  const period = await getPeriod(periodId);
  if (!period) throw new Error("Period not found");
  if (period.status !== "draft") throw new Error("Only draft periods can be recomputed");
  const { dayRows, itemRows, warnings } = await computePeriod(period);
  if (itemRows.length === 0 && dayRows.length === 0) return { employees: 0, warnings: 0 };

  await sql.begin(async (tx) => {
    // One recompute per period at a time; a second click waits for the first instead of fighting over the same rows.
    await tx`select pg_advisory_xact_lock(hashtext(${"payroll:" + periodId}))`;
    const [p] = await tx<{ status: string }[]>`select status from payroll_periods where id = ${periodId} for update`;
    if (!p || p.status !== "draft") throw new Error("Only draft periods can be recomputed");
    await tx`delete from payroll_items where period_id = ${periodId}`;
    // Days after a separation date computed earlier (before the employee was separated) are no longer theirs.
    await tx`delete from attendance_days a using employees e
             where e.id = a.employee_id and not e.active and a.work_date > e.separated_on
               and a.work_date between ${period.period_start}::date and ${period.period_end}::date`;
    for (let i = 0; i < dayRows.length; i += 1000) await upsertDays(tx, dayRows.slice(i, i + 1000));
    for (let i = 0; i < itemRows.length; i += 500) {
      const chunk = itemRows.slice(i, i + 500).map((r) => ({ ...r, details: sql.json(r.details as never) }));
      await tx`insert into payroll_items ${tx(chunk as never, Object.keys(chunk[0]) as never)}`;
    }
  });
  return { employees: itemRows.length, warnings };
}

/**
 * Works out attendance days and payroll items for a period from the current data, without saving anything.
 * runPayroll saves the result; payrollChanges compares it with what was saved at the last compute.
 */
export async function computePeriod(period: PeriodRow): Promise<{ dayRows: DayRow[]; itemRows: ItemRow[]; warnings: number }> {
  const periodId = period.id;
  const dates = datesBetween(period.period_start, period.period_end);
  const from = new Date(`${period.period_start}T00:00:00+08:00`).getTime() - 12 * 3600_000;
  const to = new Date(`${period.period_end}T23:59:59+08:00`).getTime() + 36 * 3600_000;

  await ensureSeparationDates();
  await ensureOvertimeRates();
  await ensurePunchDirection();
  await ensureShiftNightDiff();
  await ensureHalfDay();
  const [lateRates, utRates, halfDayRule] = await Promise.all([loadLateRates(), loadUndertimeRates(), loadHalfDayRule()]);
  const emps = await sql<{
    id: string; store_id: string; rest_days: number[]; rate_type: "hourly" | "daily"; rate: string;
    hours_per_day: string; minimum_wage_earner: boolean; start_time: string | null; end_time: string | null;
    break_minutes: number | null; grace_minutes: number; min_overtime_minutes: number; shift_name: string | null; separated_on: string | null;
    night_diff: boolean | null; night_diff_rate: string | null; half_day: boolean | null;
    ot_unit: "hour" | "30min" | null; ot_amount: string | null;
  }[]>`
    select e.id, case when e.active then null else e.separated_on::text end as separated_on, e.store_id, e.rest_days, e.rate_type, e.rate::text, e.hours_per_day::text, e.minimum_wage_earner, s.name as shift_name,
           s.start_time::text, s.end_time::text, s.break_minutes, st.grace_minutes, st.min_overtime_minutes,
           s.night_diff, s.night_diff_rate::text, s.half_day,
           -- Overtime rate: linked to their Rate type, or on their profile for a custom amount (Settings → Rates).
           eo.unit as ot_unit, eo.amount::text as ot_amount
    from employees e join stores st on st.id = e.store_id left join shifts s on s.id = e.shift_id
    ${sql.unsafe(EMPLOYEE_OT_JOIN)}
    -- Separated employees stay only in the cutoff that contains their separation date (and earlier ones).
    where (e.active or e.separated_on >= ${period.period_start}::date)
      -- Only the employees in this payroll's pay group (their own, else their store's, else the default group).
      and ${sql.unsafe(EMPLOYEE_PAY_GROUP)} = ${period.pay_group_id}`;
  const ids = emps.map((e) => e.id);
  if (ids.length === 0) return { dayRows: [], itemRows: [], warnings: 0 };

  const [punches, overrides, ot, holidays, advances, deductions, activeShifts, autoOn, holidayDecisions] = await Promise.all([
    ensurePunchCorrections().then(() => sql<{ employee_id: string; punched_at: Date; direction: string | null; work_date: string | null }[]>`
      select employee_id, punched_at, direction, work_date::text from punches
      where deleted_at is null and employee_id = any(${ids}::uuid[]) and punched_at between ${new Date(from)} and ${new Date(to)}`),
    sql<{ employee_id: string; work_date: string; shift_name: string | null; start_time: string | null; end_time: string | null; break_minutes: number | null; night_diff: boolean | null; night_diff_rate: string | null; half_day: boolean | null }[]>`
      select o.employee_id, o.work_date::text, s.name as shift_name, s.start_time::text, s.end_time::text, s.break_minutes, s.night_diff, s.night_diff_rate::text, s.half_day
      from schedule_overrides o left join shifts s on s.id = o.shift_id
      where o.work_date between ${period.period_start} and ${period.period_end}`,
    sql<{ employee_id: string; work_date: string; minutes: number }[]>`
      select employee_id, work_date::text, minutes from overtime_requests
      where status = 'approved' and work_date between ${period.period_start} and ${period.period_end}`,
    sql<{ holiday_date: string; name: string; kind: DayType; store_id: string | null }[]>`
      select holiday_date::text, name, kind, store_id from holidays
      where holiday_date between ${period.period_start} and ${period.period_end}`,
    ensureCashAdvanceOverride().then(() => sql<{ id: string; employee_id: string; balance: string; installment: string; next_installment: string | null; next_installment_cutoff: string | null }[]>`
      select id, employee_id, balance::text, installment::text, next_installment::text, next_installment_cutoff::text from cash_advances
      where status = 'active' and balance > 0 order by granted_on`),
    otherDeductionsFor(period, { stoppedAfterwards: period.status !== "draft" }),
    loadActiveShifts(),
    loadAutoMatchShift(),
    loadHolidayDecisions(period.period_start, period.period_end),
  ]);
  const holidayDecision = new Map(holidayDecisions.map((d) => [`${d.employee_id}|${d.work_date}`, d]));
  const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
  const fmtT = (t: Date) => t.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
  const label = (sh: Shift) => `${sh.name ? `${sh.name} ` : ""}${sh.start}–${sh.end}`;

  // Compute everything in memory first, then write it with a few bulk statements. Writing row by row meant
  // ~1,300 round trips to the database, which takes minutes over the internet to Supabase.
  let warnings = 0;
  const dayRows: DayRow[] = [];
  const itemRows: ItemRow[] = [];
  const dayRow = (employeeId: string, storeId: string, d: ReturnType<typeof computeDay>, status: string = d.status) => ({
    employee_id: employeeId, work_date: d.date, store_id: storeId, status, time_in: d.timeIn, time_out: d.timeOut,
    scheduled_minutes: d.scheduledMinutes, regular_minutes: d.regularMinutes, late_minutes: d.lateMinutes,
    undertime_minutes: d.undertimeMinutes, overtime_claimable_minutes: d.overtimeClaimableMinutes,
    overtime_approved_minutes: d.overtimeApprovedMinutes, night_diff_minutes: d.nightDiffMinutes,
    overtime_night_diff_minutes: d.overtimeNightDiffMinutes, half_day: d.halfDay,
  });
  const by = <T extends { employee_id: string }>(rows: readonly T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) (m.get(r.employee_id) ?? m.set(r.employee_id, []).get(r.employee_id)!).push(r);
    return m;
  };
  const punchesBy = by(punches), overridesBy = by(overrides), otBy = by(ot), advancesBy = by(advances), deductionsBy = by(deductions);
  // Which work day each punch belongs to, the same way Time Record decides it (work-day.ts), so a punch is never
  // counted on two days.
  const shiftOnFor = await loadShiftOn(
    ids, addDays(period.period_start, -2), addDays(period.period_end, 2),
    (id) => (punchesBy.get(id) ?? []).map((p) => new Date(p.punched_at)), (id) => marksFrom(punchesBy.get(id) ?? []),
  );

  for (const e of emps) {
    const days: PayDay[] = [];
    const myPunches = (punchesBy.get(e.id) ?? []).map((p) => new Date(p.punched_at));
    // Staff entries marked time in / time out (Manual Time Entry) decide the day's first and last punch.
    const myMarks = marksFrom(punchesBy.get(e.id) ?? []);
    // Punches moved to another work day on Payroll → Time Record.
    const myDays = daysFrom(punchesBy.get(e.id) ?? []);
    const myOverrides = overridesBy.get(e.id) ?? [];
    const myOt = otBy.get(e.id) ?? [];
    const myShiftOn = shiftOnFor(e.id);
    // Schedule check for the payroll page: days worked on another shift than scheduled, and days off with time records.
    const scheduleNotes: string[] = [];
    const holidayNotes: string[] = [];
    // A separated employee is paid only for days up to and including the separation date.
    const myDates = e.separated_on ? dates.filter((d) => d <= e.separated_on!) : dates;
    for (const date of myDates) {
      const ov = myOverrides.find((o) => o.work_date === date);
      const shiftSrc = ov ?? e;
      const off = ov ? ov.start_time === null : e.rest_days.includes(dayOfWeek(date));
      if (!shiftSrc.start_time || !shiftSrc.end_time) {
        // Day off with no shift: count only if they actually worked (uses the regular shift if any).
        if (!e.start_time || !e.end_time) {
          // Punches of this work day only: an overnight time out from the day before is not a clock-in on this day.
          const ps = dropRepeatPunches(punchesOfWorkDay(date, myPunches, myShiftOn, myMarks, myDays).sort((a, b) => a.getTime() - b.getTime()), undefined, myMarks);
          if (ps.length) scheduleNotes.push(`${fmtDay(date)}: scheduled day off but clocked in at ${fmtT(ps[0])}. No regular shift is set for this employee, so it is not paid. Set a shift for that day in Schedule.`);
          // Still save the day, so a row from an earlier compute (when the day had a shift) doesn't stay on the payslip
          // as "Present" with no pay.
          dayRows.push({
            employee_id: e.id, work_date: date, store_id: e.store_id, status: "day_off", time_in: ps[0] ?? null, time_out: ps.length > 1 ? ps[ps.length - 1] : null,
            scheduled_minutes: 0, regular_minutes: 0, late_minutes: 0, undertime_minutes: 0, overtime_claimable_minutes: 0,
            overtime_approved_minutes: 0, night_diff_minutes: 0, overtime_night_diff_minutes: 0, half_day: false,
          });
          continue;
        }
      }
      let shift: Shift = {
        start: hhmm((shiftSrc.start_time ?? e.start_time)!),
        end: hhmm((shiftSrc.end_time ?? e.end_time)!),
        breakMinutes: shiftSrc.break_minutes ?? e.break_minutes ?? 60,
      };
      shift.name = (ov?.start_time ? ov.shift_name : e.shift_name) ?? undefined;
      // Night differential only when that shift has it ticked (Settings → Stores & Shifts), at its ₱ per hour.
      shift.nightDiffPerHour = ov?.start_time ? nightDiffRateOf(ov.night_diff, ov.night_diff_rate) : nightDiffRateOf(e.night_diff, e.night_diff_rate);
      // Half-day rule only when that shift has it ticked (Settings → Stores & Shifts).
      shift.halfDay = halfDayOf(ov?.start_time ? ov.half_day : e.half_day, halfDayRule);
      // Worked a different shift than scheduled (e.g. Closing instead of Opening): count it against that shift when the
      // setting is on, and always list it on the payroll page.
      const dayPunches = punchesOfWorkDay(date, myPunches, myShiftOn, myMarks, myDays);
      if (!off && activeShifts.length) {
        const m = matchShift(date, shift, activeShifts, dayPunches, myMarks);
        if (m.switched) {
          scheduleNotes.push(autoOn
            ? `${fmtDay(date)}: scheduled ${label(shift)} but time in/out match ${label(m.shift)}. Counted as ${m.shift.name ?? "that shift"} (automatic shift switch is on).`
            : `${fmtDay(date)}: scheduled ${label(shift)} but time in/out match ${label(m.shift)}. Counted against the scheduled shift (late / overtime). Change that day in Schedule, or turn on the automatic shift switch, then recompute.`);
          if (autoOn) shift = m.shift;
        }
      }
      const approved = myOt.filter((o) => o.work_date === date).reduce((a, o) => a + o.minutes, 0);
      // A punch moved to this day counts even outside the shift's usual window (e.g. a straight duty's 4 AM time out).
      const moved = new Set(dayPunches.filter((p) => myDays.get(p.getTime()) === date).map((p) => p.getTime()));
      const result = computeDay(date, shift, dayPunches, { graceMinutes: e.grace_minutes, minOvertimeMinutes: e.min_overtime_minutes }, approved, myMarks, moved);
      const hol = holidays.find((h) => h.holiday_date === date && (!h.store_id || h.store_id === e.store_id));
      // No automatic holiday rate: every day is paid as a regular day, plus the holiday pay amount payroll staff
      // entered and approved for that employee-day (Payroll → Holiday pay).
      const dayType: DayType = "regular";
      const decision = hol ? holidayDecision.get(`${e.id}|${date}`) : undefined;
      const holidayPayable = hol && (result.status === "present" || (result.status === "absent" && !off && hol.kind !== "special"));
      let dayHolidayPay = 0;
      if (hol && holidayPayable) {
        if (decision?.status === "approved") dayHolidayPay = decision.amount;
        else holidayNotes.push(`${fmtDay(date)} (${hol.name}): ${result.status === "present" ? "worked" : "not worked"}, holiday pay ${decision?.status === "rejected" ? "rejected" : "not entered yet"}. Paid as a regular day.`);
      }
      if (off && result.status === "absent" && dayType === "regular") {
        dayRows.push(dayRow(e.id, e.store_id, result, "day_off"));
        continue;
      }
      if (off && result.status !== "absent") {
        scheduleNotes.push(result.status === "present"
          ? `${fmtDay(date)}: scheduled day off but has time in ${fmtT(result.timeIn!)} and out ${fmtT(result.timeOut!)}. Paid only for the time worked, measured against their usual shift ${label(shift)} (late and undertime apply). If they really swapped days, change the schedule and recompute.`
          : `${fmtDay(date)}: scheduled day off but has only ${result.timeIn ? `a time in (${fmtT(result.timeIn)})` : `a time out (${fmtT(result.timeOut!)})`}. Not paid until the missing time is added.`);
      }
      // A worked day off is paid only for the time worked, measured against the usual shift: late and undertime apply
      // (owner's rule, Dec 9 2026). Paid at the normal day rate, never the rest-day premium (see below).
      const r = result;
      dayRows.push(dayRow(e.id, e.store_id, r));
      // Work on a scheduled day off is paid at the normal day rate, not the rest-day premium (owner's rule, Dec 2026).
      // A holiday still gets its holiday rate. An absent day off keeps restDay so no holiday pay is given for it.
      days.push({ result: r, dayType, restDay: off && r.status !== "present", holidayPay: dayHolidayPay, nightDiffPerHour: shift.nightDiffPerHour ?? null });
    }
    // Separated in this cutoff but no day worked in it: leave them out (nothing to pay).
    if (e.separated_on && !days.some((d) => d.result.status === "present" || d.result.status === "incomplete")) continue;
    if (e.separated_on) scheduleNotes.push(`Separated on ${fmtDay(e.separated_on)}: paid for days up to that date only. Not included in later cutoffs.`);
    const lateRate = lateRateFor(lateRates, e.store_id);
    const utRate = undertimeRateFor(utRates, e.store_id);
    const pay = computePayroll(
      { rateType: e.rate_type, rate: Number(e.rate), hoursPerDay: effectiveHoursPerDay(Number(e.hours_per_day), shiftPaidMinutes(e.start_time, e.end_time, e.break_minutes)), minimumWageEarner: e.minimum_wage_earner,
        overtimeRate: e.ot_unit && e.ot_amount ? { unit: e.ot_unit, amount: Number(e.ot_amount) } : null,
        lateRatePerMinute: lateRate, undertimeRatePerMinute: utRate ? undertimePerMinute(utRate) : null },
      days,
      { contributionSchedule: "split", cutoff: period.cutoff, weekly: period.weekly },
      (advancesBy.get(e.id) ?? []).map((a) => ({ id: a.id, balance: Number(a.balance), installment: installmentFor(a, period) })),
      (deductionsBy.get(e.id) ?? []).map((d) => ({ label: d.name, amount: Number(d.amount), ...(d.remarks ? { remarks: d.remarks } : {}) })),
    );
    warnings += pay.warnings.length;
    itemRows.push({
      period_id: periodId, employee_id: e.id, store_id: e.store_id, days_present: pay.daysPresent, regular_hours: pay.regularHours,
      late_minutes: pay.lateMinutes, undertime_minutes: pay.undertimeMinutes, overtime_hours: pay.overtimeHours,
      basic_pay: pay.basicPay, late_undertime_deduction: pay.lateUndertimeDeduction, premium_pay: pay.premiumPay,
      holiday_pay: pay.holidayPay, overtime_pay: pay.overtimePay, night_diff_pay: pay.nightDiffPay, gross_pay: pay.grossPay,
      sss_ee: pay.sss.employee, sss_er: pay.sss.employer, philhealth_ee: pay.philhealth.employee, philhealth_er: pay.philhealth.employer,
      pagibig_ee: pay.pagibig.employee, pagibig_er: pay.pagibig.employer, withholding_tax: pay.withholdingTax,
      cash_advance_total: pay.cashAdvanceDeductions.reduce((a, c) => a + c.amount, 0),
      other_deductions_total: pay.otherDeductions.reduce((a, c) => a + c.amount, 0),
      total_deductions: pay.totalDeductions, net_pay: pay.netPay,
      details: { cashAdvances: pay.cashAdvanceDeductions, otherDeductions: pay.otherDeductions, warnings: pay.warnings, scheduleNotes, holidayNotes, days: pay.days, ...(lateRate ? { lateRatePerMinute: lateRate } : {}), ...(utRate ? { undertimeRate: utRate } : {}), ...(pay.nightDiffHours ? { nightDiffHours: pay.nightDiffHours } : {}), ...(pay.halfDays ? { halfDays: pay.halfDays } : {}) },
    });
  }
  return { dayRows, itemRows, warnings };
}

type Tx = TransactionSql<Record<string, never>>;

async function upsertDays(tx: Tx, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  await tx`
    insert into attendance_days ${tx(rows as never, Object.keys(rows[0]) as never)}
    on conflict (employee_id, work_date) do update set
      store_id = excluded.store_id, status = excluded.status, time_in = excluded.time_in, time_out = excluded.time_out,
      scheduled_minutes = excluded.scheduled_minutes, regular_minutes = excluded.regular_minutes, late_minutes = excluded.late_minutes,
      undertime_minutes = excluded.undertime_minutes, overtime_claimable_minutes = excluded.overtime_claimable_minutes,
      overtime_approved_minutes = excluded.overtime_approved_minutes, night_diff_minutes = excluded.night_diff_minutes,
      overtime_night_diff_minutes = excluded.overtime_night_diff_minutes, half_day = excluded.half_day, computed_at = now()`;
}

/** Lock a period and apply cash advance installments to balances. */
export async function finalizePayroll(periodId: string) {
  await ensureCashAdvanceOverride();
  const period = await getPeriod(periodId);
  if (!period) throw new Error("Period not found");
  await sql.begin(async (tx) => {
    const [p] = await tx<{ status: string }[]>`select status from payroll_periods where id = ${periodId} for update`;
    if (!p || p.status !== "draft") throw new Error("Only draft periods can be finalized");
    const items = await tx<{ id: string; details: { cashAdvances?: { id: string; amount: number }[] } }[]>`
      select id, details from payroll_items where period_id = ${periodId}`;
    for (const it of items) {
      for (const ca of it.details.cashAdvances ?? []) {
        // A one-time Per cutoff amount is used up by this cutoff: clear it (kept on the payment so Reopen can put it back).
        const [cur] = await tx<{ next_installment: string | null; next_installment_cutoff: string | null }[]>`
          select next_installment::text, next_installment_cutoff::text from cash_advances where id = ${ca.id} for update`;
        const oneTime = cur && oneTimeApplies(cur, period) ? cur.next_installment : null;
        await tx`insert into cash_advance_payments (cash_advance_id, payroll_item_id, amount, one_time_installment)
                 values (${ca.id}, ${it.id}, ${ca.amount}, ${oneTime}::numeric)`;
        await tx`update cash_advances set balance = greatest(0, balance - ${ca.amount}),
                   next_installment = case when ${oneTime}::numeric is null then next_installment else null end,
                   status = case when balance - ${ca.amount} <= 0 then 'paid' else status end where id = ${ca.id}`;
      }
    }
    await tx`update payroll_periods set status = 'finalized' where id = ${periodId}`;
  });
}

/**
 * Reopen a finalized period so it can be corrected: undoes the cash-advance installments that
 * finalizing applied, and sets the period back to draft. Recompute and finalize again afterwards.
 */
export async function reopenPayroll(periodId: string) {
  await ensureCashAdvanceOverride();
  await sql.begin(async (tx) => {
    const [p] = await tx<{ status: string }[]>`select status from payroll_periods where id = ${periodId} for update`;
    if (!p || p.status !== "finalized") throw new Error("Only finalized periods can be reopened");
    const pays = await tx<{ cash_advance_id: string; amount: string; one_time_installment: string | null }[]>`
      select c.cash_advance_id, c.amount::text, c.one_time_installment::text from cash_advance_payments c
      join payroll_items i on i.id = c.payroll_item_id where i.period_id = ${periodId}`;
    for (const c of pays) {
      // Put back a one-time Per cutoff amount this cutoff used, unless a newer one was set since.
      await tx`update cash_advances set balance = balance + ${c.amount}::numeric,
                 next_installment = coalesce(next_installment, ${c.one_time_installment}::numeric),
                 status = case when status = 'paid' then 'active' else status end where id = ${c.cash_advance_id}`;
    }
    await tx`delete from cash_advance_payments c using payroll_items i where i.id = c.payroll_item_id and i.period_id = ${periodId}`;
    await tx`update payroll_periods set status = 'draft' where id = ${periodId}`;
  });
}

/**
 * What changed since this draft payroll was last computed, worked out by computing it again from today's data
 * (nothing is saved) and comparing. Null when there is nothing to compare (not a draft, or never computed).
 */
export async function payrollChanges(periodId: string): Promise<PayrollChanges | null> {
  const period = await getPeriod(periodId);
  if (!period || period.status !== "draft") return null;
  const items = await sql<(ItemSnapshot & { name: string })[]>`
    select i.employee_id, i.store_id, i.basic_pay::text, i.late_undertime_deduction::text, i.holiday_pay::text, i.overtime_pay::text,
           i.night_diff_pay::text, i.premium_pay::text, i.gross_pay::text, i.sss_ee::text, i.philhealth_ee::text, i.pagibig_ee::text,
           i.withholding_tax::text, i.cash_advance_total::text, i.net_pay::text, i.details
    from payroll_items i where i.period_id = ${periodId}`;
  if (items.length === 0) return null;
  const [days, fresh] = await Promise.all([
    sql<DaySnapshot[]>`
      select a.employee_id, a.work_date::text, a.status, a.time_in, a.time_out, a.scheduled_minutes, a.late_minutes,
             a.undertime_minutes, a.overtime_approved_minutes
      from attendance_days a join payroll_items i on i.employee_id = a.employee_id and i.period_id = ${periodId}
      where a.work_date between ${period.period_start}::date and ${period.period_end}::date`,
    computePeriod(period),
  ]);
  const ids = [...new Set([...items.map((i) => i.employee_id), ...fresh.itemRows.map((i) => i.employee_id)])];
  const names = new Map((await sql<{ id: string; name: string }[]>`
    select id, first_name || ' ' || last_name as name from employees where id = any(${ids}::uuid[])`).map((e) => [e.id, e.name]));
  return diffPayroll(
    { items, days },
    { items: fresh.itemRows as unknown as ItemSnapshot[], days: fresh.dayRows as unknown as DaySnapshot[] },
    names,
  );
}

/** Paid minutes of a shift (length minus break; overnight shifts wrap past midnight). Null when there is no shift. */
function shiftPaidMinutes(start: string | null, end: string | null, breakMinutes: number | null): number | null {
  if (!start || !end) return null;
  const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  let len = toMin(end) - toMin(start);
  if (len <= 0) len += 24 * 60;
  return len - (breakMinutes ?? 0);
}
