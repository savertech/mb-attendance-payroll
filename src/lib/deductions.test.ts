import { describe, expect, it } from "vitest";
import { currentCutoff, cutoffByStart, cutoffFor, cutoffLabel, cutoffOptions, fitAfterPayrolls, periodFromStart, withPayrolls } from "./deductions";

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
    expect(periodFromStart("2026-12-15")).toBeNull();
    expect(periodFromStart("2026-13-01")).toBeNull();
    expect(cutoffLabel(periodFromStart("2026-02-16")!)).toBe("Feb 16–28, 2026");
  });
});

describe("custom cutoff rules", () => {
  const r = { firstStartDay: 26, firstEndDay: 10, pay1Day: 15, pay1NextMonth: false, pay2Day: 30, pay2NextMonth: false };
  it("26th–10th and 11th–25th", async () => {
    const { periodFor, rulesProblems } = await import("./periods");
    expect(rulesProblems(r)).toEqual([]);
    expect(periodFor(2027, 1, 1, r)).toEqual({ start: "2026-12-26", end: "2027-01-10", payDate: "2027-01-15", cutoff: 1 });
    expect(periodFor(2027, 2, 2, r)).toEqual({ start: "2027-02-11", end: "2027-02-25", payDate: "2027-02-28", cutoff: 2 });
    expect(cutoffFor("2026-12-28", r).start).toBe("2026-12-26");
    expect(cutoffFor("2026-12-20", r).start).toBe("2026-12-11");
    expect(cutoffOptions("2026-12-28", 1, 1, r).map((p) => p.start)).toEqual(["2026-12-11", "2026-12-26", "2027-01-11"]);
    expect(periodFromStart("2026-12-26", r)?.end).toBe("2027-01-10");
    expect(periodFromStart("2026-12-01", r)?.end).toBe("2026-12-15"); // old default cutoffs still resolve
    expect(cutoffLabel(periodFor(2027, 1, 1, r))).toBe("Dec 26, 2026 – Jan 10, 2027");
  });
  it("pay next month and rejects bad rules", async () => {
    const { periodFor, rulesProblems } = await import("./periods");
    const n = { ...r, firstStartDay: 1, firstEndDay: 15, pay2Day: 5, pay2NextMonth: true };
    expect(periodFor(2026, 12, 2, n)).toMatchObject({ start: "2026-12-16", end: "2026-12-31", payDate: "2027-01-05" });
    expect(rulesProblems({ ...r, firstStartDay: 30 })).not.toEqual([]);
    expect(rulesProblems({ ...r, firstStartDay: 1, firstEndDay: 3 })).not.toEqual([]);
  });
});

describe("cut-offs with opened payrolls", () => {
  const r = { firstStartDay: 26, firstEndDay: 10, pay1Day: 15, pay1NextMonth: false, pay2Day: 30, pay2NextMonth: false };
  const nov = { start: "2026-11-16", end: "2026-11-30", payDate: "2026-11-30", cutoff: 2 as const };
  it("trims a new cut-off that starts inside the last payroll", async () => {
    const { periodFor } = await import("./periods");
    const p = periodFor(2026, 12, 1, r); // Nov 26 – Dec 10
    const fit = fitAfterPayrolls(p, [nov]);
    expect(fit.period).toMatchObject({ start: "2026-12-01", end: "2026-12-10" });
    expect(fit.trimmedFrom).toBe(nov);
    expect(fitAfterPayrolls(periodFor(2026, 12, 2, r), [nov]).period.start).toBe("2026-12-11");
    expect(fitAfterPayrolls({ ...nov, start: "2026-11-20" }, [nov]).clash).toBe(nov);
  });
  it("lists opened payrolls in place of overlapping rule cut-offs", () => {
    const opened = { start: "2026-12-01", end: "2026-12-10", payDate: "2026-12-15", cutoff: 1 as const };
    const list = withPayrolls(cutoffOptions("2026-12-05", 1, 1, r), [nov, opened]);
    expect(list.map((p) => p.start)).toEqual(["2026-11-16", "2026-12-01", "2026-12-11"]);
    const dec = { start: "2026-12-01", end: "2026-12-15", payDate: "2026-12-15", cutoff: 1 as const };
    expect(withPayrolls(cutoffOptions("2026-12-05", 0, 1, r), [dec]).map((p) => `${p.start}..${p.end}`)).toEqual(["2026-12-01..2026-12-15", "2026-12-16..2026-12-25"]);
    expect(cutoffByStart("2026-12-01", r, [opened])?.end).toBe("2026-12-10");
    expect(currentCutoff("2026-12-05", r, [opened]).start).toBe("2026-12-01");
  });
});
