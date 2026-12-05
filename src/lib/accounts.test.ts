import { describe, expect, it } from "vitest";
import { checkPassword, hashPassword, passwordProblem, validUsername } from "./accounts";

describe("passwords", () => {
  it("hash and verify", () => {
    const h = hashPassword("correct horse");
    expect(checkPassword("correct horse", h)).toBe(true);
    expect(checkPassword("wrong horse", h)).toBe(false);
    expect(checkPassword("x", "garbage")).toBe(false);
  });
  it("rules", () => {
    expect(passwordProblem("short")).toMatch(/at least 8/);
    expect(passwordProblem("maria2026!", "maria")).toMatch(/username/);
    expect(passwordProblem("long enough pw")).toBeNull();
  });
  it("usernames", () => {
    expect(validUsername("maria.santos")).toBe(true);
    expect(validUsername("ab")).toBe(false);
    expect(validUsername("bad name")).toBe(false);
  });
});
