import { describe, expect, it } from "vitest";
import type { DayResult } from "./attendance";
import { computePayroll } from "./payroll";
import { lateRateFor } from "./late-rates";

const day = (late: number, ut = 0) => ({
  date: "2026-12-02", status: "present", scheduledMinutes: 480, regularMinutes: 480 - late - ut, lateMinutes: late,
  undertimeMinutes: ut, overtimeApprovedMinutes: 0, nightDiffMinutes: 0,
}) as unknown as DayResult;
const opts = { contributionSchedule: "split" as const, cutoff: 1 as const };
const emp = (lateRatePerMinute?: number | null) => ({ rateType: "daily" as const, rate: 480, hoursPerDay: 8, minimumWageEarner: true, lateRatePerMinute });

describe("late rate deduction", () => {
  it("without a late rate, late uses daily rate ÷ shift minutes", () => {
    expect(computePayroll(emp(null), [{ result: day(30), dayType: "regular", restDay: false }], opts).lateUndertimeDeduction).toBe(30);
  });
  it("with a late rate, late = minutes × the peso amount; undertime keeps the formula", () => {
    const r = computePayroll(emp(2.5), [{ result: day(30, 10), dayType: "regular", restDay: false }], opts);
    expect(r.lateUndertimeDeduction).toBe(30 * 2.5 + 10);
    expect(r.days[0].lateUt).toBe(85);
  });
  it("never deducts more than the day's pay", () => {
    expect(computePayroll(emp(5), [{ result: day(200), dayType: "regular", restDay: false }], opts).lateUndertimeDeduction).toBe(480);
  });
  it("store entry wins, else the All stores entry, else none", () => {
    const t = { byStore: new Map([["s1", 3]]), allStores: 1 };
    expect(lateRateFor(t, "s1")).toBe(3);
    expect(lateRateFor(t, "s2")).toBe(1);
    expect(lateRateFor({ byStore: new Map(), allStores: null }, "s2")).toBeNull();
  });
});
