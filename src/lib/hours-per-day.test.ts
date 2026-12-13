import { describe, expect, it } from "vitest";
import { computeDay, type DayResult } from "./attendance";
import { computePayroll, effectiveHoursPerDay } from "./payroll";

const absent = { date: "2026-12-25", status: "absent", scheduledMinutes: 0 } as unknown as DayResult;
const opts = { contributionSchedule: "split" as const, cutoff: 2 as const };

describe("effectiveHoursPerDay", () => {
  it("the shift's paid hours always win over the profile; profile only without a shift; else 8", () => {
    expect(effectiveHoursPerDay(8, 540)).toBe(9); // 8:00-18:00 with a 60-min break
    expect(effectiveHoursPerDay(0, 540)).toBe(9);
    expect(effectiveHoursPerDay(0, 600)).toBe(10); // same shift, no break
    expect(effectiveHoursPerDay(6, null)).toBe(6);
    expect(effectiveHoursPerDay(0, null)).toBe(8);
  });
  it("0 hours never gives NaN or ₱0 on an unworked regular holiday", () => {
    const daily = computePayroll({ rateType: "daily", rate: 645, hoursPerDay: 0, minimumWageEarner: true }, [{ result: absent, dayType: "regular_holiday", restDay: false }], opts);
    expect(daily.holidayPay).toBe(645);
    const hourly = computePayroll({ rateType: "hourly", rate: 80, hoursPerDay: 0, minimumWageEarner: true }, [{ result: absent, dayType: "regular_holiday", restDay: false }], opts);
    expect(hourly.holidayPay).toBe(640);
  });
  it("hourly unworked regular holiday pays that day's shift hours, not the profile hours", () => {
    const day = computeDay("2026-12-25", { start: "08:00", end: "18:00", breakMinutes: 0 }, []);
    const hourly = computePayroll({ rateType: "hourly", rate: 80, hoursPerDay: 8, minimumWageEarner: true }, [{ result: day, dayType: "regular_holiday", restDay: false }], opts);
    expect(hourly.holidayPay).toBe(800); // 10 h x 80
  });
  it("daily rate still pays exactly one daily rate on a 10-hour shift; late is per minute of that shift", () => {
    const at = (t: string) => new Date(`2026-12-14T${t}:00+08:00`);
    const day = computeDay("2026-12-14", { start: "08:00", end: "18:00", breakMinutes: 0 }, [at("08:30"), at("18:00")], { graceMinutes: 0, minOvertimeMinutes: 30 });
    const p = computePayroll({ rateType: "daily", rate: 600, hoursPerDay: 8, minimumWageEarner: true }, [{ result: day, dayType: "regular", restDay: false }], opts);
    expect(p.basicPay).toBe(600);
    expect(p.lateUndertimeDeduction).toBe(30); // 30 min x 600/600 min
  });
});
