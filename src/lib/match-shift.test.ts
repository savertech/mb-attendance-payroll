import { describe, expect, it } from "vitest";
import { manilaTime, matchShift, type Shift } from "./attendance";

const opening: Shift = { name: "Opening", start: "07:00", end: "16:00", breakMinutes: 60 };
const mid: Shift = { name: "Mid", start: "10:00", end: "19:00", breakMinutes: 60 };
const closing: Shift = { name: "Closing", start: "13:00", end: "22:00", breakMinutes: 60 };
const night: Shift = { name: "Night", start: "22:00", end: "07:00", breakMinutes: 60 };
const all = [opening, mid, closing, night];
const D = "2026-12-05";
const at = (t: string, add = 0) => manilaTime(D, t, add);

describe("matchShift", () => {
  it("switches an opener who worked closing hours", () => {
    const r = matchShift(D, opening, all, [at("12:55"), at("22:03")]);
    expect(r.switched).toBe(true);
    expect(r.shift.name).toBe("Closing");
  });
  it("keeps the scheduled shift when they were just late", () => {
    const r = matchShift(D, opening, all, [at("09:00"), at("16:00")]);
    expect(r.switched).toBe(false);
    expect(r.shift.name).toBe("Opening");
  });
  it("keeps the scheduled shift when nobody clocked in", () => {
    expect(matchShift(D, opening, all, []).switched).toBe(false);
  });
  it("keeps the scheduled shift when on time", () => {
    expect(matchShift(D, closing, all, [at("12:58"), at("22:01")]).switched).toBe(false);
  });
  it("matches a mid shift and a night shift", () => {
    expect(matchShift(D, opening, all, [at("10:02"), at("19:05")]).shift.name).toBe("Mid");
    expect(matchShift(D, closing, all, [at("21:55"), at("07:02", 1)]).shift.name).toBe("Night");
  });
  it("works with only a clock-in so far", () => {
    expect(matchShift(D, opening, all, [at("13:01")]).shift.name).toBe("Closing");
  });
});
