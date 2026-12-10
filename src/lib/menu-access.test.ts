import { describe, expect, it } from "vitest";
import { allowedFrom, firstAllowedHref, menuForPath, menuRoleDefault, resolveMenu } from "./menu-access";

describe("menu access", () => {
  it("maps URLs to top menus", () => {
    expect(menuForPath("/")).toBe("dashboard");
    expect(menuForPath("/stores/abc")).toBe("dashboard");
    expect(menuForPath("/payroll/time-record/1")).toBe("payroll");
    expect(menuForPath("/overtime")).toBe("payroll");
    expect(menuForPath("/settings/accounts")).toBe("settings");
    expect(menuForPath("/accounts")).toBe("settings");
    expect(menuForPath("/reports/undertime-overtime/csv")).toBe("reports");
    expect(menuForPath("/account")).toBeNull();
    expect(menuForPath("/logout")).toBeNull();
    expect(menuForPath("/payrollx")).toBeNull();
  });
  it("role decides when nothing is ticked; Allow / Deny win", () => {
    expect(menuRoleDefault("admin", "settings")).toBe(true);
    expect(menuRoleDefault("user", "devices")).toBe(true);
    expect(menuRoleDefault("supervisor", "schedule")).toBe(true);
    expect(menuRoleDefault("supervisor", "payroll")).toBe(false);
    expect(resolveMenu("admin", "payroll", "deny")).toBe(false);
    expect(resolveMenu("supervisor", "reports", "allow")).toBe(true);
  });
  it("sends a blocked account to its first allowed menu", () => {
    expect(firstAllowedHref(allowedFrom("user", { dashboard: "deny", employees: "deny" }))).toBe("/schedule");
    expect(firstAllowedHref(allowedFrom("supervisor", {}))).toBe("/schedule");
    expect(firstAllowedHref(allowedFrom("supervisor", { schedule: "deny" }))).toBe("/account");
  });
});
