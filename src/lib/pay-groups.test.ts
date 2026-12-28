import { describe, expect, it } from "vitest";
import { cutoffFor, periodFromStart, stepCutoff } from "./deductions";
import { DEFAULT_RULES, rulesProblems, type CutoffRules } from "./periods";
import { rulesSummary } from "./pay-groups";

const weekly: CutoffRules = { ...DEFAULT_RULES, kind: "weekly", weekStartDay: 1, payWeekday: 6, payWeeksLater: 0 };

describe("weekly pay groups", () => {
  it("finds the Monday–Sunday week containing a date, paid the next Saturday", () => {
    // 2026-12-15 is a Tuesday.
    const p = cutoffFor("2026-12-15", weekly);
    expect(p).toEqual({ start: "2026-12-14", end: "2026-12-20", payDate: "2026-12-26", cutoff: 1 });
  });
  it("pays on the last day of the week when that is the pay day, or weeks later", () => {
    const sunToSat: CutoffRules = { ...weekly, weekStartDay: 0, payWeekday: 6 };
    expect(cutoffFor("2026-12-15", sunToSat)).toMatchObject({ start: "2026-12-13", end: "2026-12-19", payDate: "2026-12-19" });
    expect(cutoffFor("2026-12-15", { ...sunToSat, payWeeksLater: 1 }).payDate).toBe("2026-12-26");
  });
  it("steps week by week across months and years", () => {
    const p = cutoffFor("2026-12-30", weekly);
    expect(p).toMatchObject({ start: "2026-12-28", end: "2027-01-03" });
    expect(stepCutoff(p, 1, weekly)).toMatchObject({ start: "2027-01-04", end: "2027-01-10" });
    expect(stepCutoff(p, -1, weekly)).toMatchObject({ start: "2026-12-21", end: "2026-12-27" });
  });
  it("only accepts a start date on the week's first day", () => {
    expect(periodFromStart("2026-12-14", weekly)?.end).toBe("2026-12-20");
    expect(periodFromStart("2026-12-15", weekly)).toBeNull();
  });
  it("checks weekly settings", () => {
    expect(rulesProblems(weekly)).toEqual([]);
    expect(rulesProblems({ ...weekly, payWeekday: 9 }).length).toBe(1);
  });
  it("summarises rules", () => {
    expect(rulesSummary(weekly)).toBe("Monday to Sunday, paid Saturday");
    expect(rulesSummary({ ...DEFAULT_RULES, firstStartDay: 26, firstEndDay: 10 })).toBe("26th–10th paid 15th; 11th–25th paid 30th");
  });
});

describe("semi-monthly groups still work as before", () => {
  it("11–25 / 26–10 group", () => {
    const r: CutoffRules = { ...DEFAULT_RULES, firstStartDay: 26, firstEndDay: 10 };
    expect(cutoffFor("2026-12-15", r)).toMatchObject({ start: "2026-12-11", end: "2026-12-25", cutoff: 2 });
    expect(cutoffFor("2026-12-28", r)).toMatchObject({ start: "2026-12-26", end: "2027-01-10", cutoff: 1 });
  });
});
