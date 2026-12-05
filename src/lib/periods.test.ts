import { describe, expect, it } from "vitest";
import { datesBetween, periodFor } from "./periods";

describe("periodFor", () => {
  it("first cutoff is 1st-15th paid on the 15th", () => {
    expect(periodFor(2026, 12, 1)).toEqual({ start: "2026-12-01", end: "2026-12-15", payDate: "2026-12-15", cutoff: 1 });
  });
  it("second cutoff runs to month end, paid on the 30th", () => {
    expect(periodFor(2026, 12, 2)).toEqual({ start: "2026-12-16", end: "2026-12-31", payDate: "2026-12-30", cutoff: 2 });
  });
  it("February pays on the last day", () => {
    expect(periodFor(2027, 2, 2)).toMatchObject({ end: "2027-02-28", payDate: "2027-02-28" });
    expect(periodFor(2028, 2, 2)).toMatchObject({ end: "2028-02-29", payDate: "2028-02-29" });
  });
  it("datesBetween is inclusive", () => {
    expect(datesBetween("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });
});

import { mondayOf, weekDates } from "./week";
describe("week", () => {
  it("monday of any day", () => {
    expect(mondayOf("2026-12-01")).toBe("2026-11-30"); // Tuesday
    expect(mondayOf("2026-12-06")).toBe("2026-11-30"); // Sunday
    expect(mondayOf("2026-11-30")).toBe("2026-11-30");
    expect(weekDates("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });
});
