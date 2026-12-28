import { describe, expect, it } from "vitest";
import { computeDay, manilaTime, type Shift } from "./attendance";
import { computePayroll } from "./payroll";
import { liveStatus } from "./board";

const rule = { lateMinutes: 150, undertimeMinutes: 210, timeIn: "13:00", timeOut: "12:00" };
const shift: Shift = { start: "08:00", end: "17:00", breakMinutes: 60, halfDay: rule };
const D = "2026-12-02";
const t = (hhmm: string) => manilaTime(D, hhmm);
const rules = { graceMinutes: 15, minOvertimeMinutes: 30 };
const opts = { contributionSchedule: "split" as const, cutoff: 1 as const };
const emp = { rateType: "daily" as const, rate: 500, hoursPerDay: 8, minimumWageEarner: true };

describe("half-day rule", () => {
  it("is a normal late day at exactly 150 minutes late", () => {
    const d = computeDay(D, shift, [t("10:30"), t("17:00")], rules);
    expect(d.halfDay).toBe(false);
    expect(d.lateMinutes).toBe(150);
  });
  it("is a half day from 1 PM when more than 150 minutes late; on time at 1 PM", () => {
    const d = computeDay(D, shift, [t("10:31"), t("17:00")], rules);
    expect(d.halfDay).toBe(true);
    expect(d.lateMinutes).toBe(0);
    expect(d.regularMinutes).toBe(240);
  });
  it("counts late from 1 PM: 1:20 PM = 20 minutes late", () => {
    const d = computeDay(D, shift, [t("13:20"), t("17:00")], rules);
    expect(d.halfDay).toBe(true);
    expect(d.lateMinutes).toBe(20);
    expect(d.regularMinutes).toBe(220);
  });
  it("keeps the store's grace on the half-day time in", () => {
    const d = computeDay(D, shift, [t("13:10"), t("17:00")], rules);
    expect(d.lateMinutes).toBe(0);
  });
  it("counts undertime and overtime against the shift end", () => {
    const ut = computeDay(D, shift, [t("13:00"), t("16:30")], rules);
    expect(ut.undertimeMinutes).toBe(30);
    const ot = computeDay(D, shift, [t("13:00"), t("18:00")], rules, 60);
    expect(ot.overtimeClaimableMinutes).toBe(60);
    expect(ot.overtimeApprovedMinutes).toBe(60);
  });
  it("does nothing on shifts without the rule ticked", () => {
    const d = computeDay(D, { ...shift, halfDay: null }, [t("13:20"), t("17:00")], rules);
    expect(d.halfDay).toBe(false);
    expect(d.lateMinutes).toBe(320);
  });
  it("is skipped when 1 PM is outside the shift (night shift)", () => {
    const night: Shift = { start: "22:00", end: "06:00", breakMinutes: 60, halfDay: rule };
    const d = computeDay(D, night, [t("23:00"), manilaTime(D, "06:00", 1)], rules);
    expect(d.halfDay).toBe(false);
  });
  it("pays half the daily rate, late at the normal per-minute rate, and counts 0.5 day", () => {
    const d = computeDay(D, shift, [t("13:20"), t("17:00")], rules);
    const r = computePayroll(emp, [{ result: d, dayType: "regular", restDay: false }], opts);
    expect(r.basicPay).toBe(250);
    expect(r.lateUndertimeDeduction).toBeCloseTo(20 * (500 / 480), 2);
    expect(r.daysPresent).toBe(0.5);
    expect(r.halfDays).toBe(1);
    expect(r.days[0].halfDay).toBe(true);
  });
  it("pays a full day plus a half day as 1.5 days", () => {
    const full = computeDay("2026-12-03", shift, [manilaTime("2026-12-03", "08:00"), manilaTime("2026-12-03", "17:00")], rules);
    const half = computeDay(D, shift, [t("13:00"), t("17:00")], rules);
    const r = computePayroll(emp, [{ result: half, dayType: "regular", restDay: false }, { result: full, dayType: "regular", restDay: false }], opts);
    expect(r.basicPay).toBe(750);
    expect(r.daysPresent).toBe(1.5);
  });
  it("dashboard shows late from 1 PM on a half day", () => {
    const row = liveStatus({ id: "e", name: "A", storeId: "s", shift, restDays: [], punches: [t("13:20")] }, t("14:00"));
    expect(row.lateMinutes).toBe(20);
    expect(row.halfDay).toBe(true);
  });
  it("dashboard does not mark a normal day as half day", () => {
    const row = liveStatus({ id: "e", name: "A", storeId: "s", shift, restDays: [], punches: [t("09:00")] }, t("10:00"));
    expect(row.halfDay).toBeUndefined();
    expect(row.lateMinutes).toBe(60);
  });

  describe("rules 2 + 4: undertime half day", () => {
    it("is a normal day at exactly 210 minutes undertime", () => {
      const d = computeDay(D, shift, [t("08:00"), t("13:30")], rules);
      expect(d.halfDay).toBe(false);
      expect(d.undertimeMinutes).toBe(210);
    });
    it("is a half day from the shift start to 12 PM, no undertime, when leaving 12 PM onwards", () => {
      for (const out of ["12:00", "12:30", "13:29"]) {
        const d = computeDay(D, shift, [t("08:00"), t(out)], rules);
        expect(d.halfDay).toBe(true);
        expect(d.undertimeMinutes).toBe(0);
        expect(d.regularMinutes).toBe(240);
      }
    });
    it("is a normal day with undertime when leaving before 12 PM", () => {
      const d = computeDay(D, shift, [t("08:00"), t("11:30")], rules);
      expect(d.halfDay).toBe(false);
      expect(d.undertimeMinutes).toBe(330);
    });
    it("still counts late from the shift start on an undertime half day", () => {
      const d = computeDay(D, shift, [t("08:30"), t("12:15")], rules);
      expect(d.halfDay).toBe(true);
      expect(d.lateMinutes).toBe(30);
      expect(d.undertimeMinutes).toBe(0);
      expect(d.regularMinutes).toBe(210);
    });
    it("lets the late rule win when both match", () => {
      const d = computeDay(D, shift, [t("13:00"), t("13:20")], rules);
      expect(d.halfDay).toBe(true);
      expect(d.lateMinutes).toBe(0);
      expect(d.undertimeMinutes).toBe(220);
    });
    it("does nothing on shifts without the rule ticked or without the undertime values", () => {
      expect(computeDay(D, { ...shift, halfDay: null }, [t("08:00"), t("12:30")], rules).halfDay).toBe(false);
      expect(computeDay(D, { ...shift, halfDay: { lateMinutes: 150, timeIn: "13:00" } }, [t("08:00"), t("12:30")], rules).halfDay).toBe(false);
    });
    it("uses the customized minutes and time out", () => {
      const s2: Shift = { ...shift, halfDay: { ...rule, undertimeMinutes: 120, timeOut: "14:00" } };
      const d = computeDay(D, s2, [t("08:00"), t("14:30")], rules);
      expect(d.halfDay).toBe(true);
      expect(d.regularMinutes).toBe(360);
      expect(computeDay(D, s2, [t("08:00"), t("13:30")], rules).halfDay).toBe(false);
    });
    it("is skipped when 12 PM is outside the shift (night shift)", () => {
      const night: Shift = { start: "22:00", end: "06:00", breakMinutes: 60, halfDay: rule };
      expect(computeDay(D, night, [t("22:00"), t("23:00")], rules).halfDay).toBe(false);
    });
    it("pays half the daily rate", () => {
      const d = computeDay(D, shift, [t("08:00"), t("12:30")], rules);
      const r = computePayroll(emp, [{ result: d, dayType: "regular", restDay: false }], opts);
      expect(r.basicPay).toBe(250);
      expect(r.lateUndertimeDeduction).toBe(0);
      expect(r.daysPresent).toBe(0.5);
    });
    it("dashboard marks a half day after a clock out from 12 PM, not while on duty", () => {
      const out = liveStatus({ id: "e", name: "A", storeId: "s", shift, restDays: [], punches: [t("08:00"), t("12:10")] }, t("12:30"));
      expect(out.halfDay).toBe(true);
      const on = liveStatus({ id: "e", name: "A", storeId: "s", shift, restDays: [], punches: [t("08:00")] }, t("12:30"));
      expect(on.halfDay).toBeUndefined();
    });
  });
});
