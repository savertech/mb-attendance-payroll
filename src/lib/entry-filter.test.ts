import { describe, expect, it } from "vitest";
import { entryWindow } from "./entry-filter";
import { DEFAULT_RULES } from "./periods";

describe("entryWindow", () => {
  it("is null with no filter", () => expect(entryWindow({}, DEFAULT_RULES, [])).toBeNull());
  it("one date = that day", () => {
    expect(entryWindow({ from: "2026-12-05" }, DEFAULT_RULES, [])).toMatchObject({ start: "2026-12-05", end: "2026-12-05", label: "Dec 5, 2026" });
    expect(entryWindow({ to: "2026-12-05" }, DEFAULT_RULES, [])).toMatchObject({ start: "2026-12-05", end: "2026-12-05" });
  });
  it("orders a swapped range", () => expect(entryWindow({ from: "2026-12-09", to: "2026-12-02" }, DEFAULT_RULES, [])).toMatchObject({ start: "2026-12-02", end: "2026-12-09" }));
  it("cut-off wins over dates and follows the rules", () => {
    expect(entryWindow({ cutoff: "2026-11-16", from: "2026-12-01" }, DEFAULT_RULES, [])).toMatchObject({ start: "2026-11-16", end: "2026-11-30", cutoff: "2026-11-16" });
  });
  it("an opened payroll keeps its own dates", () => {
    const opened = [{ start: "2026-12-01", end: "2026-12-10", payDate: "2026-12-15", cutoff: 1 as const }];
    expect(entryWindow({ cutoff: "2026-12-01" }, DEFAULT_RULES, opened)).toMatchObject({ start: "2026-12-01", end: "2026-12-10" });
  });
  it("ignores junk", () => expect(entryWindow({ from: "x", cutoff: "2026-13-40" }, DEFAULT_RULES, [])).toBeNull());
});
