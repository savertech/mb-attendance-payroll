// Semi-monthly payroll computation (Philippine Labor Code premiums).
import type { DayResult } from "./attendance";
import { pagibig, philhealth, sss, withholdingTax, type Contribution } from "./ph-contributions";

const r2 = (n: number) => Math.round(n * 100) / 100;

export type DayType = "regular" | "special" | "regular_holiday" | "double_holiday";

export interface PayDay {
  result: DayResult;
  dayType: DayType;
  restDay: boolean;
}

export interface EmployeePay {
  rateType: "hourly" | "daily";
  rate: number; // PHP per hour or per day
  hoursPerDay: number; // usually 8; used to convert daily -> hourly
  minimumWageEarner: boolean; // exempt from withholding tax
  /** Flat overtime rate from Settings → Rates (linked to the Rate type, or on the profile for a custom amount). None = overtime is not paid. */
  overtimeRate?: OvertimeRate | null;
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
}

export function computePayroll(
  emp: EmployeePay,
  days: PayDay[],
  opts: PayrollOptions,
  cashAdvances: CashAdvance[] = [],
  otherDeductions: OtherDeduction[] = [],
): PayrollResult {
  const hourly = emp.rateType === "daily" ? emp.rate / emp.hoursPerDay : emp.rate;
  const perMin = hourly / 60;
  const warnings: string[] = [];

  let daysPresent = 0, regMin = 0, late = 0, ut = 0, otMin = 0;
  let basic = 0, lateUt = 0, premium = 0, holiday = 0, ot = 0, nd = 0;

  for (const { result: d, dayType, restDay } of days) {
    if (d.status === "incomplete") {
      warnings.push(`${d.date}: only one punch recorded; not paid until corrected`);
      continue;
    }
    if (d.status === "absent") {
      if ((dayType === "regular_holiday" || dayType === "double_holiday") && !restDay) {
        holiday += hourly * emp.hoursPerDay * (dayType === "double_holiday" ? 2 : 1);
      }
      continue;
    }
    const m = dayMultiplier(dayType, restDay);
    daysPresent++;
    regMin += d.regularMinutes;
    late += d.lateMinutes;
    ut += d.undertimeMinutes;
    otMin += d.overtimeApprovedMinutes;
    basic += d.scheduledMinutes * perMin;
    lateUt += Math.min(d.scheduledMinutes, d.lateMinutes + d.undertimeMinutes) * perMin;
    premium += d.regularMinutes * perMin * (m - 1);
    ot += overtimePayFor(d.overtimeApprovedMinutes, emp.overtimeRate);
    nd += d.nightDiffMinutes * perMin * m * 0.1; // regular hours only; overtime is paid at the flat overtime rate
  }

  if (otMin > 0 && !emp.overtimeRate) warnings.push("Approved overtime not paid: no overtime rate for this employee's Rate type (Settings → Rates)");
  holiday += opts.holidayPayAmount ?? 0;
  basic = r2(basic); lateUt = r2(lateUt); premium = r2(premium);
  holiday = r2(holiday); ot = r2(ot); nd = r2(nd);
  const gross = r2(basic - lateUt + premium + holiday + ot + nd);

  // Monthly contributions, deducted per the schedule.
  const monthly = opts.monthlyBasis ?? (basic - lateUt + holiday) * 2;
  const share = opts.contributionSchedule === "split" ? 0.5 : opts.cutoff === 2 ? 1 : 0;
  const scale = (c: Contribution): Contribution => ({ employee: r2(c.employee * share), employer: r2(c.employer * share) });
  const s = scale(sss(monthly)), p = scale(philhealth(monthly)), g = scale(pagibig(monthly));
  const gov = r2(s.employee + p.employee + g.employee);

  // Minimum wage earners are exempt from tax on basic, holiday, OT and night diff pay.
  const tax = emp.minimumWageEarner ? 0 : withholdingTax(gross - gov);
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
    grossPay: gross,
    sss: s,
    philhealth: p,
    pagibig: g,
    withholdingTax: tax,
    cashAdvanceDeductions: caDeductions,
    otherDeductions,
    totalDeductions,
    netPay: r2(gross - totalDeductions),
    warnings,
  };
}
