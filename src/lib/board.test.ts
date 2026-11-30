import { describe, expect, it } from "vitest";
import { liveStatus, type BoardEmployee } from "./board";
import { manilaTime } from "./attendance";

const t = (hm: string, add = 0) => manilaTime("2026-12-01", hm, add); // a Tuesday
const emp = (over: Partial<BoardEmployee> = {}): BoardEmployee => ({
  id: "e1", name: "Ana", storeId: "s1", shift: { start: "08:00", end: "17:00", breakMinutes: 60 },
  restDays: [0], offDates: [], punches: [], ...over,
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
  it("rest day and override day off", () => {
    expect(liveStatus(emp({ restDays: [2] }), t("10:00")).status).toBe("day_off");
    expect(liveStatus(emp({ offDates: ["2026-12-01"] }), t("10:00")).status).toBe("day_off");
  });
  it("overnight shift still on duty after midnight", () => {
    const e = emp({ shift: { start: "22:00", end: "06:00", breakMinutes: 60 }, punches: [t("21:55")] });
    const r = liveStatus(e, t("02:00", 1));
    expect(r).toMatchObject({ status: "on_duty", businessDate: "2026-12-01" });
  });
});
