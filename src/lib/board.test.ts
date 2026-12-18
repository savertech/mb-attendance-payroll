import { describe, expect, it } from "vitest";
import { liveStatus, type BoardEmployee } from "./board";
import { manilaTime } from "./attendance";

const t = (hm: string, add = 0) => manilaTime("2026-12-01", hm, add); // a Tuesday
const emp = (over: Partial<BoardEmployee> = {}): BoardEmployee => ({
  id: "e1", name: "Ana", storeId: "s1", shift: { start: "08:00", end: "17:00", breakMinutes: 60 },
  restDays: [0], punches: [], ...over,
});

describe("liveStatus", () => {
  it("scheduled before shift, late_not_in after grace", () => {
    expect(liveStatus(emp(), t("07:30")).status).toBe("scheduled");
    expect(liveStatus(emp(), t("08:10")).status).toBe("scheduled");
    expect(liveStatus(emp(), t("08:20")).status).toBe("late_not_in");
    expect(liveStatus(emp(), t("17:30")).status).toBe("absent");
  });
  it("on duty after one punch, clocked out after two", () => {
    const r = liveStatus(emp({ punches: [t("08:25")] }), t("10:00"));
    expect(r).toMatchObject({ status: "on_duty", lateMinutes: 25 });
    expect(liveStatus(emp({ punches: [t("07:58"), t("17:02")] }), t("18:00")).status).toBe("clocked_out");
  });
  it("a double tap at clock-in still shows on duty", () => {
    expect(liveStatus(emp({ punches: [t("07:58"), t("07:59")] }), t("10:00")).status).toBe("on_duty");
    expect(liveStatus(emp({ shift: null, punches: [t("07:58"), t("08:00")] }), t("10:00")).status).toBe("on_duty");
  });
  it("rest day and override day off", () => {
    expect(liveStatus(emp({ restDays: [2] }), t("10:00")).status).toBe("day_off");
    expect(liveStatus(emp({ schedule: { "2026-12-01": null } }), t("10:00")).status).toBe("day_off");
  });
  it("no shift assigned but clocked in today counts as on duty", () => {
    const e = emp({ shift: null, punches: [t("14:20")] });
    expect(liveStatus(emp({ shift: null }), t("15:00")).status).toBe("day_off");
    expect(liveStatus(e, t("15:00"))).toMatchObject({ status: "on_duty", shiftLabel: "No shift" });
    expect(liveStatus(emp({ shift: null, punches: [t("14:20"), t("18:00")] }), t("19:00")).status).toBe("clocked_out");
    // A punch from yesterday does not count for today
    expect(liveStatus(emp({ shift: null, punches: [t("14:20", -1)] }), t("10:00")).status).toBe("day_off");
    // Came in on a rest day
    expect(liveStatus(emp({ restDays: [2], punches: [t("09:00")] }), t("10:00")).status).toBe("on_duty");
  });
  it("roster shift overrides the default shift and rest day", () => {
    const late = { "2026-12-01": { start: "13:00", end: "22:00", breakMinutes: 60 } };
    expect(liveStatus(emp({ schedule: late }), t("10:00")).status).toBe("scheduled");
    expect(liveStatus(emp({ schedule: late, punches: [t("13:20")] }), t("14:00"))).toMatchObject({ status: "on_duty", lateMinutes: 20, shiftLabel: "13:00–22:00" });
    // Working on a default rest day because the roster says so
    expect(liveStatus(emp({ restDays: [2], schedule: late }), t("14:00")).status).toBe("late_not_in");
  });
  it("overnight shift still on duty after midnight", () => {
    const e = emp({ shift: { start: "22:00", end: "06:00", breakMinutes: 60 }, punches: [t("21:55")] });
    const r = liveStatus(e, t("02:00", 1));
    expect(r).toMatchObject({ status: "on_duty", businessDate: "2026-12-01" });
  });
  it("overnight shift closed after midnight is not a new time in the next day", () => {
    // Schedule PM 3 PM-1 AM on Dec 1 only, no regular shift; in 2:57 PM, out 1:05 AM Dec 2.
    const e = emp({ shift: null, schedule: { "2026-12-01": { start: "15:00", end: "01:00", breakMinutes: 60 } }, punches: [t("14:57"), t("01:05", 1)] });
    expect(liveStatus(e, t("02:00", 1))).toMatchObject({ status: "clocked_out", businessDate: "2026-12-01" });
    expect(liveStatus(e, t("10:15", 1))).toMatchObject({ status: "day_off", shiftLabel: "No shift" });
    // Same with a regular day shift the next day: the 1:05 AM punch is not her time in for it.
    const d = emp({ shift: { start: "05:00", end: "14:00", breakMinutes: 60 }, schedule: e.schedule, punches: e.punches });
    expect(liveStatus(d, t("10:15", 1)).status).toBe("late_not_in");
    // Not closed yet: still on duty overnight, and a time in today after it still counts.
    expect(liveStatus(emp({ ...e, punches: [t("14:57"), t("01:05", 1), t("14:58", 1)] }), t("15:30", 1)).status).toBe("on_duty");
  });
  it("still on duty after midnight with no shift or a day shift, until the time out", () => {
    // No shift either day: in 3:53 PM, not out yet at 12:30 AM.
    const n = emp({ shift: null, punches: [t("15:53")] });
    expect(liveStatus(n, t("00:30", 1))).toMatchObject({ status: "on_duty", businessDate: "2026-12-01", shiftLabel: "No shift" });
    // Out at 1:05 AM: clocked out, and that punch is not a new time in.
    const out = emp({ shift: null, punches: [t("15:53"), t("01:05", 1)] });
    expect(liveStatus(out, t("02:00", 1))).toMatchObject({ status: "clocked_out", businessDate: "2026-12-01" });
    expect(liveStatus(out, t("10:00", 1)).status).not.toBe("on_duty");
    // Clocked in again the next afternoon: a new day, on duty.
    expect(liveStatus(emp({ shift: null, punches: [t("15:53"), t("01:05", 1), t("15:50", 1)] }), t("16:00", 1))).toMatchObject({ status: "on_duty", businessDate: "2026-12-02" });
    // Forgot to clock out: after 16 hours it no longer shows as on duty.
    expect(liveStatus(n, t("09:00", 1)).status).toBe("day_off");
    // Day shift 1 PM-10 PM working past midnight.
    const day = emp({ shift: { start: "13:00", end: "22:00", breakMinutes: 60 }, restDays: [3], punches: [t("12:55")] });
    expect(liveStatus(day, t("00:30", 1))).toMatchObject({ status: "on_duty", businessDate: "2026-12-01" });
    const dayOut = emp({ ...day, punches: [t("12:55"), t("00:45", 1)] });
    expect(liveStatus(dayOut, t("02:00", 1)).status).toBe("day_off"); // Dec 2 is a rest day; the 12:45 AM out is not a time in
  });
  it("no shift yesterday: the day before's overnight time out doesn't hide today's open time in", () => {
    // Floater 6 PM-4 AM on Nov 30, no Schedule on Dec 1, Floater again Dec 2; in 6:12 PM, out 4:19 AM Dec 1, in 6:04 PM Dec 1.
    const floater = { start: "18:00", end: "04:00", breakMinutes: 60 };
    const e = emp({
      shift: null, restDays: [0],
      schedule: { "2026-11-30": floater, "2026-12-02": floater },
      punches: [t("18:12", -1), t("04:19"), t("18:04")],
    });
    expect(liveStatus(e, t("00:57", 1))).toMatchObject({ status: "on_duty", businessDate: "2026-12-01", shiftLabel: "No shift" });
  });
});

describe("early time in after an overnight shift the day before", () => {
  it("Albert Palanas: 8:24 AM time in on the AM shift is on duty today, not read as yesterday's 3 PM–1 AM shift", () => {
    const pm = { start: "15:00", end: "01:00", breakMinutes: 60, name: "PM" };
    const am = { start: "08:00", end: "18:00", breakMinutes: 60, name: "AM" };
    const e: BoardEmployee = {
      id: "a", name: "Albert", storeId: "s", shift: pm, restDays: [],
      schedule: { "2026-12-15": pm, "2026-12-16": am }, punches: [manilaTime("2026-12-16", "08:24")],
    };
    for (const hm of ["08:30", "09:30", "12:00"]) {
      const r = liveStatus(e, manilaTime("2026-12-16", hm));
      expect(r.status).toBe("on_duty");
      expect(r.businessDate).toBe("2026-12-16");
    }
  });
});

describe("punches moved on Time Record", () => {
  // Anne Apalla: 8 AM-6 PM daily, straight duty 1:12 PM Dec 16 to 4:01 AM Dec 17 (with a repeat tap), 4:01 AM moved to Dec 16.
  const am = { start: "08:00", end: "18:00", breakMinutes: 60 };
  const tin = manilaTime("2026-12-16", "13:12");
  const tout = manilaTime("2026-12-17", "04:01");
  const rep = new Date(tout.getTime() + 20_000);
  const emp = { id: "a", name: "Anne", storeId: "s", shift: am, restDays: [], punches: [tin, tout, rep] };
  it("without the move, 4:01 AM is today's time in", () => {
    const r = liveStatus(emp, manilaTime("2026-12-17", "21:43"));
    expect(r.status).toBe("on_duty");
  });
  it("after the move (repeat tap follows), today has no time in", () => {
    const r = liveStatus({ ...emp, days: new Map([[tout.getTime(), "2026-12-16"]]) }, manilaTime("2026-12-17", "21:43"));
    expect(r.status).toBe("absent");
    expect(r.timeIn).toBeNull();
  });
});
