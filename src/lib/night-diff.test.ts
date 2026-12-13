import { describe, expect, it } from "vitest";
import type { DayResult } from "./attendance";
import { computePayroll, nightDiffFor } from "./payroll";
import { nightDiffRateOf } from "./shift-night-diff";

const day = (nightMinutes: number) => ({
  date: "2026-12-02", status: "present", scheduledMinutes: 480, regularMinutes: 480, lateMinutes: 0,
  undertimeMinutes: 0, overtimeApprovedMinutes: 0, nightDiffMinutes: nightMinutes,
}) as unknown as DayResult;
const opts = { contributionSchedule: "split" as const, cutoff: 1 as const };
const emp = { rateType: "daily" as const, rate: 480, hoursPerDay: 8, minimumWageEarner: true };

describe("night differential per shift", () => {
  it("is 0 when the shift does not have it ticked, even for night hours", () => {
    const r = computePayroll(emp, [{ result: day(480), dayType: "regular", restDay: false }], opts);
    expect(r.nightDiffPay).toBe(0);
    expect(r.grossPay).toBe(480);
  });
  it("pays the shift's amount per WHOLE night hour (90 min = 1 hour)", () => {
    const r = computePayroll(emp, [{ result: day(90), dayType: "regular", restDay: false, nightDiffPerHour: 20 }], opts);
    expect(r.nightDiffPay).toBe(20);
    expect(r.nightDiffHours).toBe(1);
    expect(r.days[0].nightDiff).toBe(20);
    expect(r.days[0].nightDiffHours).toBe(1);
    expect(r.grossPay).toBe(500);
  });
  it("pays nothing under 60 night minutes", () => {
    const r = computePayroll(emp, [{ result: day(59), dayType: "regular", restDay: false, nightDiffPerHour: 20 }], opts);
    expect(r.nightDiffPay).toBe(0);
    expect(r.nightDiffHours).toBe(0);
  });
  it("adds up over days, each with its own shift's amount", () => {
    const r = computePayroll(emp, [
      { result: day(480), dayType: "regular", restDay: false, nightDiffPerHour: 10 },
      { result: { ...day(480), date: "2026-12-03" } as DayResult, dayType: "regular", restDay: false, nightDiffPerHour: null },
    ], opts);
    expect(r.nightDiffPay).toBe(80);
  });
  it("helpers: unticked or ₱0 means none", () => {
    expect(nightDiffRateOf(false, "25")).toBeNull();
    expect(nightDiffRateOf(true, "0")).toBeNull();
    expect(nightDiffRateOf(true, "25.50")).toBe(25.5);
    expect(nightDiffFor(45, 40)).toBe(0);
    expect(nightDiffFor(150, 40)).toBe(80);
    expect(nightDiffFor(45, null)).toBe(0);
  });
});
