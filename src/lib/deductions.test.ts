import { describe, expect, it } from "vitest";
import { cutoffFor, cutoffLabel, cutoffOptions, periodFromStart } from "./deductions";

describe("deduction cutoffs", () => {
  it("finds the cutoff for a date", () => {
    expect(cutoffFor("2026-12-01").start).toBe("2026-12-01");
    expect(cutoffFor("2026-12-16").start).toBe("2026-12-16");
    expect(cutoffFor("2026-02-28").end).toBe("2026-02-28");
  });
  it("lists cutoffs across year ends", () => {
    expect(cutoffOptions("2026-12-20", 2, 3).map((p) => p.start)).toEqual([
      "2026-11-16", "2026-12-01", "2026-12-16", "2027-01-01", "2027-01-16", "2027-02-01",
    ]);
    expect(cutoffOptions("2027-01-03", 1, 0).map((p) => p.start)).toEqual(["2026-12-16", "2027-01-01"]);
  });
  it("parses and labels cutoff starts", () => {
    expect(periodFromStart("2026-12-16")?.end).toBe("2026-12-31");
    expect(periodFromStart("2026-12-05")).toBeNull();
    expect(periodFromStart("2026-13-01")).toBeNull();
    expect(cutoffLabel(periodFromStart("2026-02-16")!)).toBe("Feb 16–28, 2026");
  });
});
