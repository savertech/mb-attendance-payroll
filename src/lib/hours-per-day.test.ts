import { describe, expect, it } from "vitest";
import type { DayResult } from "./attendance";
import { computePayroll, effectiveHoursPerDay } from "./payroll";

const absent = { date: "2026-12-25", status: "absent", scheduledMinutes: 0 } as unknown as DayResult;

describe("effectiveHoursPerDay", () => {
  it("uses own value, else shift paid hours, else 8", () => {
    expect(effectiveHoursPerDay(8, 540)).toBe(8);
    expect(effectiveHoursPerDay(0, 540)).toBe(9);
    expect(effectiveHoursPerDay(0, null)).toBe(8);
  });
  it("0 hours never gives NaN or ₱0 on an unworked regular holiday", () => {
    const daily = computePayroll({ rateType: "daily", rate: 645, hoursPerDay: 0, minimumWageEarner: true }, [{ result: absent, dayType: "regular_holiday", restDay: false }], { contributionSchedule: "split", cutoff: 2 });
    expect(daily.holidayPay).toBe(645);
    const hourly = computePayroll({ rateType: "hourly", rate: 80, hoursPerDay: 0, minimumWageEarner: true }, [{ result: absent, dayType: "regular_holiday", restDay: false }], { contributionSchedule: "split", cutoff: 2 });
    expect(hourly.holidayPay).toBe(640);
  });
});
