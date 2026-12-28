import { describe, expect, it } from "vitest";
import { looksLikeProblem } from "./notice";

describe("looksLikeProblem", () => {
  it("spots problems", () => {
    for (const m of ["PIN must be 4-6 digits", "Device ID can only have letters and numbers", "Enter a time and a reason",
      "Time cannot be in the future", "Nothing selected.", "Not saved: pick a store.", "Only admins can edit devices.",
      "Device ID 12 is already used by Ana", "Not changed: your account is not allowed to approve or reject overtime."])
      expect(looksLikeProblem(m), m).toBe(true);
  });
  it("leaves results alone", () => {
    for (const m of ["PIN saved", "Device ID saved", "Time entry saved", "Device saved", "Approved 3 overtime entries. Recompute payroll to apply.",
      "Device ABC deleted. Its punches were kept."])
      expect(looksLikeProblem(m), m).toBe(false);
  });
});
