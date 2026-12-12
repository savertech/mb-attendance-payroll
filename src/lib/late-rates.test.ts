import { describe, expect, it } from "vitest";
import type { DayResult } from "./attendance";
import { computePayroll } from "./payroll";
import { lateRateFor, undertimePerMinute, undertimeRateFor } from "./late-rates";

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

describe("undertime rate deduction", () => {
  const e = (undertimeRatePerMinute: number | null, lateRatePerMinute: number | null = null) =>
    ({ ...emp(lateRatePerMinute), undertimeRatePerMinute });
  it("per minute: minutes short × amount; late keeps its own rule", () => {
    const r = computePayroll(e(3), [{ result: day(30, 20), dayType: "regular", restDay: false }], opts);
    expect(r.lateUndertimeDeduction).toBe(30 + 60);
  });
  it("per hour is prorated by the minute", () => {
    expect(undertimePerMinute({ unit: "hour", amount: 60 })).toBe(1);
    const r = computePayroll(e(undertimePerMinute({ unit: "hour", amount: 90 })), [{ result: day(0, 20), dayType: "regular", restDay: false }], opts);
    expect(r.lateUndertimeDeduction).toBe(30);
  });
  it("store entry wins, else All stores, else none", () => {
    const t = { byStore: new Map([["s1", { unit: "hour" as const, amount: 60 }]]), allStores: { unit: "minute" as const, amount: 2 } };
    expect(undertimeRateFor(t, "s1")?.unit).toBe("hour");
    expect(undertimeRateFor(t, "s2")?.amount).toBe(2);
    expect(undertimeRateFor({ byStore: new Map(), allStores: null }, "s2")).toBeNull();
  });
});
