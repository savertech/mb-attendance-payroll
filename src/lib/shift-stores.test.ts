import { describe, expect, it } from "vitest";
import { shiftAppliesTo } from "./shift-stores";

describe("shiftAppliesTo", () => {
  const limits = new Map([["night", ["s1", "s2"]], ["empty", []]]);
  it("applies everywhere when the shift has no stores ticked", () => {
    expect(shiftAppliesTo(limits, "am", "s9")).toBe(true);
    expect(shiftAppliesTo(limits, "empty", "s9")).toBe(true);
  });
  it("applies only to ticked stores", () => {
    expect(shiftAppliesTo(limits, "night", "s1")).toBe(true);
    expect(shiftAppliesTo(limits, "night", "s3")).toBe(false);
  });
});
