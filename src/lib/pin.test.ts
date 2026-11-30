import { describe, expect, it } from "vitest";
import { checkPin, hashPin, isValidPin } from "./manual-punch";

describe("PINs", () => {
  it("hashes with a salt and verifies", () => {
    const h = hashPin("1234");
    expect(h).not.toContain("1234");
    expect(hashPin("1234")).not.toBe(h);
    expect(checkPin("1234", h)).toBe(true);
    expect(checkPin("1235", h)).toBe(false);
    expect(checkPin("1234", null)).toBe(false);
  });
  it("accepts 4-6 digits only", () => {
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("123456")).toBe(true);
    expect(isValidPin("123")).toBe(false);
    expect(isValidPin("12a4")).toBe(false);
  });
});
