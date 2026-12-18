// Semi-monthly payroll computation (Philippine Labor Code premiums).
import type { DayResult } from "./attendance";
import { pagibig, philhealth, sss, TAX_WEEKLY_2023, withholdingTax, type Contribution } from "./ph-contributions";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type DayType = "regular" | "special" | "regular_holiday" | "double_holiday";

export interface PayDay {
  result: DayResult;
  dayType: DayType;
  restDay: boolean;
  /** Holiday pay entered and approved for this day (Payroll → Holiday pay). */
  holidayPay?: number;
  /** ₱ per night hour from the day's shift when it has Night differential ticked. None = no night differential that day. */
  nightDiffPerHour?: number | null;
}

/** One day's share of gross pay, shown on the payslip's time record. Rounded to centavos for display. */
export interface DayPay {
  date: string;
  basic: number;
  lateUt: number; // deducted
  premium: number;
  holiday: number;
  overtime: number;
  nightDiff: number;
  /** Whole night hours paid that day (night differential). */
  nightDiffHours?: number;
  /** Half day (half-day rule): basic is half the day's pay. */
  halfDay?: boolean;
  gross: number;
}

export interface EmployeePay {
  rateType: "hourly" | "daily";
  rate: number; // PHP per hour or per day
  hoursPerDay: number; // pass effectiveHoursPerDay(): the shift's paid hours when they have a shift, else the profile value, else 8
  minimumWageEarner: boolean; // exempt from withholding tax
  /** Flat overtime rate from Settings → Rates (linked to the Rate type, or on the profile for a custom amount). None = overtime is not paid. */
  overtimeRate?: OvertimeRate | null;
  /** Peso amount per minute late from Settings → Rates → Late Rate Deduction (by store). None = late uses the per-minute pay formula. */
  lateRatePerMinute?: number | null;
  /** Peso amount per minute of undertime from Settings → Rates → Undertime Rate Deduction (per hour already ÷ 60). None = the per-minute pay formula. */
  undertimeRatePerMinute?: number | null;
}

export type OvertimeUnit = "hour" | "30min";
export interface OvertimeRate { unit: OvertimeUnit; amount: number }

/**
 * Overtime pay for one day's approved minutes: whole blocks only (per hour = 60 min, per 30 minutes = 30 min) x the amount.
 * The owner's rule (Dec 2026): no 125% / rest day / holiday multipliers and no overtime night differential.
 */
export function overtimePayFor(minutes: number, rate: OvertimeRate | null | undefined): number {
  if (!rate || !(minutes > 0)) return 0;
  return r2(Math.floor(minutes / (rate.unit === "hour" ? 60 : 30)) * rate.amount);
}

/**
 * Night differential hours for one day: whole hours only (owner's rule, Dec 13 2026). Under 60 night minutes = 0,
 * 90 minutes = 1 hour, 150 minutes = 2 hours. No rate (shift not ticked) = 0.
 */
export function nightDiffHoursFor(nightMinutes: number, perHour: number | null | undefined): number {
  if (!perHour || !(perHour > 0) || !(nightMinutes > 0)) return 0;
  return Math.floor(nightMinutes / 60);
}

/** Night differential for one day: whole night hours x the shift's ₱ per hour. */
export function nightDiffFor(nightMinutes: number, perHour: number | null | undefined): number {
  return nightDiffHoursFor(nightMinutes, perHour) * (perHour ?? 0);
}

export interface CashAdvance {
  id: string;
  balance: number;
  installment: number; // amount to deduct each cutoff
}

export interface OtherDeduction {
  label: string;
  amount: number;
  remarks?: string; // shown on the payslip
}

export interface PayrollOptions {
  /** "split": half of the monthly employee share each cutoff; "second": full share on the 2nd cutoff only. */
  contributionSchedule: "split" | "second";
  cutoff: 1 | 2; // 1 = 1st-15th (paid 15th), 2 = 16th-end (paid 30th)
  /** Weekly pay groups: contributions are worked out from the week's pay x 52/12 and 12/52 of the monthly share is
   * deducted each week; withholding tax uses the weekly table. Semi-monthly when left out. */
  weekly?: boolean;
  /** Monthly compensation used for SSS/PhilHealth/Pag-IBIG. Defaults to this cutoff's basic earnings x 2. */
  monthlyBasis?: number;
  /** Holiday pay entered by payroll staff (Payroll → Holiday pay), added as is. No automatic holiday rate. */
  holidayPayAmount?: number;
}

/** DOLE premium multipliers for work on a given day (first 8 hours). */
export function dayMultiplier(dayType: DayType, restDay: boolean): number {
  const m = { regular: 1.0, special: 1.3, regular_holiday: 2.0, double_holiday: 3.0 }[dayType];
  if (!restDay) return m;
  return dayType === "regular" ? 1.3 : dayType === "special" ? 1.5 : r2(m * 1.3);
}

export interface PayrollResult {
  daysPresent: number;
  regularHours: number;
  lateMinutes: number;
  undertimeMinutes: number;
  overtimeHours: number;
  basicPay: number; // scheduled pay for days worked at ordinary rate
  lateUndertimeDeduction: number;
  premiumPay: number; // rest day / holiday premium on regular hours
  holidayPay: number; // unworked regular holidays
  overtimePay: number;
  nightDiffPay: number;
  /** Whole night hours paid in the cutoff. */
  nightDiffHours: number;
  /** Days paid as half days (half-day rule); each counts 0.5 in daysPresent. */
  halfDays: number;
  grossPay: number;
  sss: Contribution;
  philhealth: Contribution;
  pagibig: Contribution;
  withholdingTax: number;
  cashAdvanceDeductions: { id: string; amount: number }[];
  otherDeductions: OtherDeduction[];
  totalDeductions: number;
  netPay: number;
  warnings: string[];
  /** Per-day breakdown of gross pay (days with pay only). */
  days: DayPay[];
}

/**
 * Hours per day used for pay. The shift always wins (owner's rule, Dec 13 2026): with a shift it is the shift's paid hours
 * (end - start - break), whatever the profile says. The profile's Hours per day is only a fallback when there is no shift,
 * and 8 when that is 0 too.
 */
export function effectiveHoursPerDay(hoursPerDay: number, shiftPaidMinutes?: number | null): number {
  if (shiftPaidMinutes && shiftPaidMinutes > 0) return shiftPaidMinutes / 60;
  if (hoursPerDay > 0) return hoursPerDay;
  return 8;
}

export function computePayroll(
  emp: EmployeePay,
  days: PayDay[],
  opts: PayrollOptions,
  cashAdvances: CashAdvance[] = [],
  otherDeductions: OtherDeduction[] = [],
): PayrollResult {
  const hoursPerDay = effectiveHoursPerDay(emp.hoursPerDay);
  const hourly = emp.rateType === "daily" ? emp.rate / hoursPerDay : emp.rate;
  const hourlyPerMin = hourly / 60;
  const warnings: string[] = [];

  let daysPresent = 0, regMin = 0, late = 0, ut = 0, otMin = 0;
  let basic = 0, lateUt = 0, premium = 0, holiday = 0, ot = 0, nd = 0;

  const dayPays: DayPay[] = [];
  let ndHours = 0, halfDays = 0;
  const addDay = (date: string, x: Omit<DayPay, "date" | "gross">) => {
    const gross = x.basic - x.lateUt + x.premium + x.holiday + x.overtime + x.nightDiff;
    if (x.basic || x.holiday || x.overtime) {
      dayPays.push({
        date, basic: r2(x.basic), lateUt: r2(x.lateUt), premium: r2(x.premium), holiday: r2(x.holiday),
        overtime: r2(x.overtime), nightDiff: r2(x.nightDiff), ...(x.nightDiffHours ? { nightDiffHours: x.nightDiffHours } : {}),
        ...(x.halfDay ? { halfDay: true } : {}), gross: r2(gross),
      });
    }
  };
  for (const day of days) {
    const { result: d, dayType, restDay, holidayPay: dayHoliday = 0 } = day;
    if (d.status === "incomplete") {
      warnings.push(`${d.date}: only one punch recorded (${d.timeIn ? "no time out" : "no time in"}); not paid until corrected`);
      holiday += dayHoliday;
      addDay(d.date, { basic: 0, lateUt: 0, premium: 0, holiday: dayHoliday, overtime: 0, nightDiff: 0 });
      continue;
    }
    if (d.status === "absent") {
      let h = dayHoliday;
      if ((dayType === "regular_holiday" || dayType === "double_holiday") && !restDay) {
        // A daily rate is paid per day. An hourly rate pays that day's shift paid hours (Schedule or profile shift).
        const dayRate = emp.rateType === "daily" ? emp.rate : d.scheduledMinutes > 0 ? hourlyPerMin * d.scheduledMinutes : hourly * hoursPerDay;
        h += dayRate * (dayType === "double_holiday" ? 2 : 1);
      }
      holiday += h;
      addDay(d.date, { basic: 0, lateUt: 0, premium: 0, holiday: h, overtime: 0, nightDiff: 0 });
      continue;
    }
    const m = dayMultiplier(dayType, restDay);
    // A daily rate pays one full shift, however long the shift is (e.g. 9 paid hours still earns the daily rate).
    // Late, undertime, premium and night diff are worked out per minute of that shift. Hourly rates pay per paid minute.
    const perMin = emp.rateType === "daily" && d.scheduledMinutes > 0 ? emp.rate / d.scheduledMinutes : hourlyPerMin;
    daysPresent += d.halfDay ? 0.5 : 1; // a half day counts as half a day worked
    if (d.halfDay) halfDays++;
    regMin += d.regularMinutes;
    late += d.lateMinutes;
    ut += d.undertimeMinutes;
    otMin += d.overtimeApprovedMinutes;
    // A daily rate is paid per day, never per hour. A half day (half-day rule) pays half the day's pay (owner's rule, Dec 14 2026);
    // late and undertime are still taken at the same per-minute rate, counted against the half-day schedule.
    const dayBasic = (emp.rateType === "daily" ? emp.rate : d.scheduledMinutes * perMin) * (d.halfDay ? 0.5 : 1);
    // Late and undertime: the store's Late / Undertime Rate Deduction per minute when it has one, else the pay formula.
    // A day's late + undertime never takes more than that day's basic pay.
    const lateRate = emp.lateRatePerMinute && emp.lateRatePerMinute > 0 ? emp.lateRatePerMinute : null;
    const utRate = emp.undertimeRatePerMinute && emp.undertimeRatePerMinute > 0 ? emp.undertimeRatePerMinute : null;
    const lateUtDay = lateRate || utRate
      ? Math.min(dayBasic, d.lateMinutes * (lateRate ?? perMin) + d.undertimeMinutes * (utRate ?? perMin))
      : Math.min(dayBasic, Math.min(d.scheduledMinutes, d.lateMinutes + d.undertimeMinutes) * perMin);
    const x = {
      basic: dayBasic,
      lateUt: lateUtDay,
      premium: d.regularMinutes * perMin * (m - 1),
      holiday: dayHoliday,
      overtime: overtimePayFor(d.overtimeApprovedMinutes, emp.overtimeRate),
      // Night differential only on shifts that have it ticked: the shift's ₱ per hour x WHOLE night hours worked (10 PM-6 AM),
      // under 60 minutes pays nothing. Regular hours only; overtime is paid at the flat overtime rate (owner's rule, Dec 13 2026).
      nightDiff: nightDiffFor(d.nightDiffMinutes, day.nightDiffPerHour),
      nightDiffHours: nightDiffHoursFor(d.nightDiffMinutes, day.nightDiffPerHour),
      halfDay: d.halfDay,
    };
    basic += x.basic; lateUt += x.lateUt; premium += x.premium; holiday += x.holiday; ot += x.overtime; nd += x.nightDiff; ndHours += x.nightDiffHours;
    addDay(d.date, x);
  }

  if (otMin > 0 && !emp.overtimeRate) warnings.push("Approved overtime not paid: no overtime rate for this employee's Rate type (Settings → Rates)");
  holiday += opts.holidayPayAmount ?? 0;
  basic = r2(basic); lateUt = r2(lateUt); premium = r2(premium);
  holiday = r2(holiday); ot = r2(ot); nd = r2(nd);
  const gross = r2(basic - lateUt + premium + holiday + ot + nd);

  // Monthly contributions, deducted per the schedule.
  const perMonth = opts.weekly ? 52 / 12 : 2;
  const monthly = opts.monthlyBasis ?? (basic - lateUt + holiday) * perMonth;
  const share = opts.weekly ? 1 / perMonth : opts.contributionSchedule === "split" ? 0.5 : opts.cutoff === 2 ? 1 : 0;
  const scale = (c: Contribution): Contribution => ({ employee: r2(c.employee * share), employer: r2(c.employer * share) });
  const s = scale(sss(monthly)), p = scale(philhealth(monthly)), g = scale(pagibig(monthly));
  const gov = r2(s.employee + p.employee + g.employee);

  // Minimum wage earners are exempt from tax on basic, holiday, OT and night diff pay.
  const tax = emp.minimumWageEarner ? 0 : withholdingTax(gross - gov, opts.weekly ? TAX_WEEKLY_2023 : undefined);
  const other = r2(otherDeductions.reduce((a, o) => a + o.amount, 0));

  // Cash advances come last and never push net pay below zero.
  let room = r2(gross - gov - tax - other);
  if (room < 0) warnings.push("Mandatory and other deductions exceed gross pay");
  const caDeductions: { id: string; amount: number }[] = [];
  for (const ca of cashAdvances) {
    const want = Math.min(ca.balance, ca.installment);
    const amount = r2(Math.max(0, Math.min(want, room)));
    if (amount < want) warnings.push(`Cash advance ${ca.id}: deducted ${amount} of ${r2(want)} (insufficient pay)`);
    if (amount > 0) caDeductions.push({ id: ca.id, amount });
    room = r2(room - amount);
  }
  const ca = r2(caDeductions.reduce((a, c) => a + c.amount, 0));
  const totalDeductions = r2(gov + tax + other + ca);

  return {
    daysPresent,
    regularHours: r2(regMin / 60),
    lateMinutes: late,
    undertimeMinutes: ut,
    overtimeHours: r2(otMin / 60),
    basicPay: basic,
    lateUndertimeDeduction: lateUt,
    premiumPay: premium,
    holidayPay: holiday,
    overtimePay: ot,
    nightDiffPay: nd,
    nightDiffHours: ndHours,
    halfDays,
    grossPay: gross,
    sss: s,
    philhealth: p,
    pagibig: g,
    withholdingTax: tax,
    cashAdvanceDeductions: caDeductions,
    otherDeductions,
    totalDeductions,
    netPay: r2(gross - totalDeductions),
    days: dayPays,
    warnings,
  };
}
