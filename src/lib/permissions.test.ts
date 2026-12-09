import { describe, expect, it } from "vitest";
import { isPermissionKey, PERMISSIONS, resolvePermission, roleDefault } from "./permissions";

describe("role access", () => {
  it("falls back to the role when nothing is ticked", () => {
    expect(roleDefault("admin", "ca.delete")).toBe(true);
    expect(roleDefault("user", "ca.delete")).toBe(false);
    expect(roleDefault("user", "overtime.decide")).toBe(true);
    expect(roleDefault("supervisor", "ca.decide")).toBe(false);
    expect(resolvePermission("user", "ca.delete", null)).toBe(false);
  });
  it("Allow and Deny win over the role", () => {
    expect(resolvePermission("user", "ca.delete", "allow")).toBe(true);
    expect(resolvePermission("admin", "ca.delete", "deny")).toBe(false);
    expect(resolvePermission("admin", "overtime.decide", "deny")).toBe(false);
  });
  it("keys", () => {
    expect(PERMISSIONS.map((p) => p.key)).toEqual(["ca.delete", "overtime.decide", "ca.decide"]);
    expect(isPermissionKey("ca.delete")).toBe(true);
    expect(isPermissionKey("nope")).toBe(false);
  });
});
