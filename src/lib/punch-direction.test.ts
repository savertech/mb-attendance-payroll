import { describe, expect, it } from "vitest";
import { computeDay, manilaTime, matchShift, pickInOut, type Shift } from "./attendance";
import { liveStatus } from "./board";
import { marksFrom } from "./punch-direction";

const D = "2026-12-01"; // a Tuesday
const t = (hm: string, add = 0) => manilaTime(D, hm, add);
const day: Shift = { start: "08:00", end: "17:00", breakMinutes: 60 };
const mk = (...m: [Date, "in" | "out"][]) => new Map(m.map(([d, x]) => [d.getTime(), x]));

describe("pickInOut", () => {
  it("without marks: first punch in, last out, one punch = time in", () => {
    expect(pickInOut([t("08:00"), t("12:00"), t("17:00")])).toEqual({ timeIn: t("08:00"), timeOut: t("17:00") });
    expect(pickInOut([t("08:00")])).toEqual({ timeIn: t("08:00"), timeOut: null });
  });
  it("a lone punch marked out is a time out with no time in", () => {
    expect(pickInOut([t("17:00")], mk([t("17:00"), "out"]))).toEqual({ timeIn: null, timeOut: t("17:00") });
  });
  it("a marked time in is the first punch even if a device punch is earlier", () => {
    expect(pickInOut([t("07:40"), t("08:00"), t("17:00")], mk([t("08:00"), "in"]))).toEqual({ timeIn: t("08:00"), timeOut: t("17:00") });
  });
  it("a marked time out is the last punch even if a device punch is later", () => {
    expect(pickInOut([t("08:00"), t("17:00"), t("18:30")], mk([t("17:00"), "out"]))).toEqual({ timeIn: t("08:00"), timeOut: t("17:00") });
  });
  it("contradicting marks fall back to order", () => {
    const r = pickInOut([t("08:00"), t("17:00")], mk([t("08:00"), "out"], [t("17:00"), "in"]));
    expect(r).toEqual({ timeIn: t("08:00"), timeOut: t("17:00") });
  });
});

describe("computeDay with marked entries", () => {
  it("lone time out is incomplete with the time out kept", () => {
    const r = computeDay(D, day, [t("17:00")], undefined, 0, mk([t("17:00"), "out"]));
    expect(r).toMatchObject({ status: "incomplete", timeIn: null, timeOut: t("17:00") });
  });
  it("marked time in overrides an early stray punch for lateness", () => {
    const r = computeDay(D, day, [t("06:30"), t("08:30"), t("17:00")], undefined, 0, mk([t("08:30"), "in"]));
    expect(r).toMatchObject({ status: "present", lateMinutes: 30, timeIn: t("08:30") });
  });
  it("marked time out stops a later punch from counting as overtime", () => {
    const r = computeDay(D, day, [t("08:00"), t("17:00"), t("20:00")], undefined, 180, mk([t("17:00"), "out"]));
    expect(r).toMatchObject({ status: "present", overtimeClaimableMinutes: 0, timeOut: t("17:00") });
  });
  it("a marked entry is not dropped as a repeat tap", () => {
    const r = computeDay(D, day, [t("08:00"), t("08:02")], undefined, 0, mk([t("08:02"), "out"]));
    expect(r).toMatchObject({ status: "present", timeIn: t("08:00"), timeOut: t("08:02") });
  });
  it("unmarked punches behave as before", () => {
    expect(computeDay(D, day, [t("08:00")]).status).toBe("incomplete");
    expect(computeDay(D, day, [t("08:00"), t("17:00")]).status).toBe("present");
  });
  it("matchShift accepts marks", () => {
    expect(matchShift(D, day, [day], [t("17:00")], mk([t("17:00"), "out"])).switched).toBe(false);
  });
});

describe("marksFrom and the dashboard", () => {
  it("builds marks from rows, skipping blanks", () => {
    const m = marksFrom([{ punched_at: t("08:00"), direction: "in" }, { punched_at: t("12:00"), direction: null }]);
    expect([...m.entries()]).toEqual([[t("08:00").getTime(), "in"]]);
  });
  it("a lone marked time out shows clocked out", () => {
    const r = liveStatus({ id: "e", name: "A", storeId: "s", shift: day, restDays: [0], punches: [t("17:00")], marks: mk([t("17:00"), "out"]) }, t("17:30"));
    expect(r).toMatchObject({ status: "clocked_out", timeIn: null, timeOut: t("17:00"), lateMinutes: 0 });
  });
});
