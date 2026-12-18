import { describe, expect, it } from "vitest";
import { computeDay, manilaTime, nightMinutes, type Shift } from "./attendance";
import { computePayroll, dayMultiplier, overtimePayFor, type EmployeePay } from "./payroll";
import { pagibig, philhealth, sss, sssMsc, withholdingTax } from "./ph-contributions";

const day: Shift = { start: "08:00", end: "17:00", breakMinutes: 60 };
const night: Shift = { start: "22:00", end: "07:00", breakMinutes: 60 };
const t = (d: string, hm: string, add = 0) => manilaTime(d, hm, add);

describe("computeDay", () => {
  it("absent with no punches", () => {
    expect(computeDay("2026-12-01", day, []).status).toBe("absent");
  });
  it("no time out yet: late still shows (Albert Palanas, 8:24 AM on an 8 AM shift)", () => {
    const d = computeDay("2026-12-16", day, [t("2026-12-16", "08:24")]);
    expect(d.status).toBe("incomplete");
    expect(d.lateMinutes).toBe(24);
    expect(computeDay("2026-12-16", day, [t("2026-12-16", "08:10")]).lateMinutes).toBe(0); // within grace
  });
  it("an unpaid day with no time out deducts no late", () => {
    const d = computeDay("2026-12-16", day, [t("2026-12-16", "08:24")]);
    const p = computePayroll({ rateType: "daily", rate: 500, hoursPerDay: 8, minimumWageEarner: false } as EmployeePay, [{ result: d, dayType: "regular", restDay: false }] as never, { contributionSchedule: "split", cutoff: 1 });
    expect(p.lateMinutes).toBe(0);
  });
  it("incomplete with one punch", () => {
    expect(computeDay("2026-12-01", day, [t("2026-12-01", "08:00")]).status).toBe("incomplete");
  });
  it("on time, full day", () => {
    const r = computeDay("2026-12-01", day, [t("2026-12-01", "07:50"), t("2026-12-01", "17:05")]);
    expect(r).toMatchObject({ status: "present", regularMinutes: 480, lateMinutes: 0, undertimeMinutes: 0, overtimeClaimableMinutes: 0 });
  });
  it("within 15-min grace is not late", () => {
    const r = computeDay("2026-12-01", day, [t("2026-12-01", "08:15"), t("2026-12-01", "17:00")]);
    expect(r.lateMinutes).toBe(0);
    expect(r.regularMinutes).toBe(480);
  });
  it("past grace counts from shift start", () => {
    const r = computeDay("2026-12-01", day, [t("2026-12-01", "08:20"), t("2026-12-01", "17:00")]);
    expect(r.lateMinutes).toBe(20);
    expect(r.regularMinutes).toBe(460);
  });
  it("undertime and overtime needing approval", () => {
    const ut = computeDay("2026-12-01", day, [t("2026-12-01", "08:00"), t("2026-12-01", "16:30")]);
    expect(ut.undertimeMinutes).toBe(30);
    const ot = computeDay("2026-12-01", day, [t("2026-12-01", "08:00"), t("2026-12-01", "19:00")]);
    expect(ot.overtimeClaimableMinutes).toBe(120);
    expect(ot.overtimeApprovedMinutes).toBe(0);
    const ok = computeDay("2026-12-01", day, [t("2026-12-01", "08:00"), t("2026-12-01", "19:00")], undefined, 90);
    expect(ok.overtimeApprovedMinutes).toBe(90);
  });
  it("short OT under 30 min ignored", () => {
    const r = computeDay("2026-12-01", day, [t("2026-12-01", "08:00"), t("2026-12-01", "17:20")]);
    expect(r.overtimeClaimableMinutes).toBe(0);
  });
  it("overnight shift with night differential", () => {
    const r = computeDay("2026-12-01", night, [t("2026-12-01", "21:55"), t("2026-12-01", "07:00", 1)]);
    expect(r).toMatchObject({ status: "present", regularMinutes: 480, lateMinutes: 0 });
    expect(r.nightDiffMinutes).toBe(480); // 22:00-06:00 = 480, capped at regular minutes
  });
  it("nightMinutes counts only 22:00-06:00", () => {
    expect(nightMinutes(t("2026-12-01", "20:00"), t("2026-12-01", "23:00"))).toBe(60);
    expect(nightMinutes(t("2026-12-01", "05:00"), t("2026-12-01", "08:00"))).toBe(60);
  });
});

describe("contributions", () => {
  it("SSS MSC brackets and caps", () => {
    expect(sssMsc(3000)).toBe(5000);
    expect(sssMsc(5249.99)).toBe(5000);
    expect(sssMsc(5250)).toBe(5500);
    expect(sssMsc(50000)).toBe(35000);
    expect(sss(15000).employee).toBe(750);
    expect(sss(50000).employee).toBe(1750);
  });
  it("PhilHealth floor, ceiling and split", () => {
    expect(philhealth(8000).employee).toBe(250);
    expect(philhealth(20000).employee).toBe(500);
    expect(philhealth(200000).employee).toBe(2500);
  });
  it("Pag-IBIG capped at 200", () => {
    expect(pagibig(1200).employee).toBe(12);
    expect(pagibig(15000).employee).toBe(200);
  });
  it("semi-monthly withholding tax", () => {
    expect(withholdingTax(10000)).toBe(0);
    expect(withholdingTax(15000)).toBeCloseTo(687.45, 2);
    expect(withholdingTax(20000)).toBeCloseTo(937.5 + 3333 * 0.2, 2);
  });
});

describe("payroll", () => {
  const emp: EmployeePay = { rateType: "daily", rate: 645, hoursPerDay: 8, minimumWageEarner: true, overtimeRate: { unit: "30min", amount: 50 } };
  const full = (date: string, ot = 0) =>
    computeDay(date, day, [t(date, "08:00"), t(date, ot ? "19:00" : "17:00")], undefined, ot);

  it("multipliers follow DOLE", () => {
    expect(dayMultiplier("regular", true)).toBe(1.3);
    expect(dayMultiplier("special", false)).toBe(1.3);
    expect(dayMultiplier("special", true)).toBe(1.5);
    expect(dayMultiplier("regular_holiday", false)).toBe(2);
    expect(dayMultiplier("regular_holiday", true)).toBe(2.6);
  });

  it("overtime is paid in whole blocks at the flat overtime rate", () => {
    expect(overtimePayFor(120, { unit: "hour", amount: 100 })).toBe(200);
    expect(overtimePayFor(119, { unit: "hour", amount: 100 })).toBe(100);
    expect(overtimePayFor(75, { unit: "30min", amount: 45 })).toBe(90);
    expect(overtimePayFor(29, { unit: "30min", amount: 45 })).toBe(0);
    expect(overtimePayFor(90, null)).toBe(0);
  });

  it("computes gross, deductions and net with cash advance", () => {
    const days = Array.from({ length: 13 }, (_, i) => ({
      result: full(`2026-12-${String(i + 1).padStart(2, "0")}`, i === 0 ? 120 : 0),
      dayType: "regular" as const,
      restDay: false,
    }));
    const late = computeDay("2026-12-14", day, [t("2026-12-14", "08:30"), t("2026-12-14", "17:00")]);
    days.push({ result: late, dayType: "regular", restDay: false });
    const r = computePayroll(emp, days, { contributionSchedule: "split", cutoff: 1 }, [
      { id: "CA1", balance: 1500, installment: 1000 },
    ], [{ label: "Uniform", amount: 200 }]);

    expect(r.daysPresent).toBe(14);
    expect(r.basicPay).toBe(9030); // 14 x 645
    expect(r.lateUndertimeDeduction).toBeCloseTo(30 * (645 / 480), 2);
    expect(r.overtimePay).toBe(200); // 120 min = 4 blocks of 30 min x 50
    expect(r.withholdingTax).toBe(0);
    expect(r.cashAdvanceDeductions).toEqual([{ id: "CA1", amount: 1000 }]);
    expect(r.netPay).toBeCloseTo(r.grossPay - r.totalDeductions, 2);
    expect(r.netPay).toBeGreaterThan(0);
  });

  it("weekly pay groups deduct a weekly share of contributions (12/52 of the monthly amount)", () => {
    const week = Array.from({ length: 6 }, (_, i) => ({
      result: full(`2026-12-${String(i + 14).padStart(2, "0")}`, 0), dayType: "regular" as const, restDay: false,
    }));
    const w = computePayroll(emp, week, { contributionSchedule: "split", cutoff: 1, weekly: true });
    expect(w.basicPay).toBe(3870); // 6 x 645
    const monthly = 3870 * 52 / 12; // ≈ 16,770
    const semi = computePayroll(emp, week, { contributionSchedule: "split", cutoff: 1, monthlyBasis: monthly });
    // Same monthly basis: weekly share = monthly x 12/52, semi-monthly share = monthly / 2.
    expect(w.sss.employee).toBeCloseTo(semi.sss.employee * 2 * 12 / 52, 1);
    expect(w.withholdingTax).toBe(0); // under the weekly ₱4,808 threshold
  });

  it("a daily rate pays the daily amount for a full day even on a 9-paid-hour shift", () => {
    const long = { ...day, start: "08:00", end: "18:00", breakMinutes: 60 }; // 9 paid hours
    const d500: EmployeePay = { ...emp, rate: 500 };
    const fullDay = computeDay("2026-12-12", long, [t("2026-12-12", "07:55"), t("2026-12-12", "18:31")]);
    expect(fullDay.scheduledMinutes).toBe(540);
    const r = computePayroll(d500, [{ result: fullDay, dayType: "regular", restDay: false }], { contributionSchedule: "split", cutoff: 1 });
    expect(r.basicPay).toBe(500);
    expect(r.grossPay).toBe(500);
    expect(r.days[0].gross).toBe(500);
    // 54 minutes undertime on a 540-minute shift = 1/10 of the day
    const short = computeDay("2026-12-12", long, [t("2026-12-12", "08:00"), t("2026-12-12", "17:06")]);
    const r2 = computePayroll(d500, [{ result: short, dayType: "regular", restDay: false }], { contributionSchedule: "split", cutoff: 1 });
    expect(r2.grossPay).toBe(450);
  });

  it("a daily rate is paid per day: basic = days x daily rate, never hours x hourly", () => {
    const d500: EmployeePay = { ...emp, rate: 500, hoursPerDay: 8 };
    const odd = { ...day, start: "08:00", end: "15:20", breakMinutes: 0 }; // 7h20 paid
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"].map((dt) => ({
      result: computeDay(dt, odd, [t(dt, "07:50"), t(dt, "15:30")]), dayType: "regular" as const, restDay: false,
    }));
    const r = computePayroll(d500, days, { contributionSchedule: "split", cutoff: 1 });
    expect(r.basicPay).toBe(1500);
    expect(r.days.map((x) => x.basic)).toEqual([500, 500, 500]);
    const hol = computePayroll({ ...d500, hoursPerDay: 0 }, [{ result: computeDay("2026-12-25", odd, []), dayType: "regular_holiday", restDay: false }], { contributionSchedule: "split", cutoff: 2 });
    expect(hol.holidayPay).toBe(500);
  });

  it("pays unworked regular holiday, not special day", () => {
    const absent = computeDay("2026-12-25", day, []);
    const r = computePayroll(emp, [
      { result: absent, dayType: "regular_holiday", restDay: false },
      { result: computeDay("2026-12-24", day, []), dayType: "special", restDay: false },
    ], { contributionSchedule: "second", cutoff: 2 });
    expect(r.holidayPay).toBe(645);
  });

  it("cash advance never makes net negative", () => {
    const r = computePayroll(emp, [{ result: full("2026-12-01"), dayType: "regular", restDay: false }],
      { contributionSchedule: "split", cutoff: 1, monthlyBasis: 0 },
      [{ id: "CA1", balance: 5000, installment: 5000 }]);
    expect(r.netPay).toBe(0);
    expect(r.warnings.length).toBe(1);
  });

  it("per-day gross pay adds up to gross pay", () => {
    const late = computeDay("2026-12-02", day, [t("2026-12-02", "08:30"), t("2026-12-02", "17:00")]);
    const r = computePayroll(emp, [
      { result: full("2026-12-01", 120), dayType: "regular", restDay: false },
      { result: late, dayType: "regular", restDay: false, holidayPay: 500 },
      { result: computeDay("2026-12-03", day, []), dayType: "regular", restDay: false },
    ], { contributionSchedule: "split", cutoff: 1 });
    expect(r.days.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(r.days[0]).toMatchObject({ basic: 645, lateUt: 0, overtime: 200, gross: 845 });
    expect(r.days[1]).toMatchObject({ basic: 645, lateUt: 40.31, holiday: 500, gross: 1104.69 });
    expect(r.holidayPay).toBe(500);
    expect(r.days.reduce((a, d) => a + d.gross, 0)).toBeCloseTo(r.grossPay, 2);
  });
});

describe("repeat punches", () => {
  it("drops punches within 3 minutes of the last kept one", async () => {
    const { dropRepeatPunches } = await import("./attendance");
    const d = "2026-12-01";
    const kept = dropRepeatPunches([t(d, "08:01"), t(d, "07:58"), t(d, "07:59"), t(d, "12:00"), t(d, "12:04"), t(d, "17:00")]);
    expect(kept.map((x) => x.getTime())).toEqual([t(d, "07:58"), t(d, "12:00"), t(d, "12:04"), t(d, "17:00")].map((x) => x.getTime()));
  });
  it("pay uses first and last punch; middle punches and double taps don't matter", () => {
    const d = "2026-12-01";
    const r = computeDay(d, day, [t(d, "07:55"), t(d, "07:56"), t(d, "12:02"), t(d, "12:58"), t(d, "17:03"), t(d, "17:04")]);
    expect(r.status).toBe("present");
    expect(r.timeIn?.getTime()).toBe(t(d, "07:55").getTime());
    expect(r.timeOut?.getTime()).toBe(t(d, "17:03").getTime());
    expect(r.lateMinutes).toBe(0);
    expect(r.undertimeMinutes).toBe(0);
    expect(r.regularMinutes).toBe(480);
  });
  it("a double tap at clock-in alone stays incomplete", () => {
    const d = "2026-12-01";
    expect(computeDay(d, day, [t(d, "07:55"), t(d, "07:56")]).status).toBe("incomplete");
  });
});
