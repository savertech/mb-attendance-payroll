import { describe, expect, it } from "vitest";
import { accessForPath, allowedFrom, deniedRedirect, firstAllowedHref, menuForPath, menuHref, menuRoleDefault, PAYROLL_SUBS, resolveMenu } from "./menu-access";
import { PAYROLL_TABS } from "../app/payroll/tabs";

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
  it("Payroll sub-tabs match the Payroll tab bar", () => {
    expect(PAYROLL_SUBS.map((p) => [p.href, p.label])).toEqual(PAYROLL_TABS.map((t) => [t.href, t.label]));
  });
  it("maps payroll URLs to their sub-tab", () => {
    expect(accessForPath("/payroll")).toBe("payroll.cutoff");
    expect(accessForPath("/payroll/3f2a")).toBe("payroll.cutoff");
    expect(accessForPath("/payroll/3f2a/payslip/9")).toBe("payroll.cutoff");
    expect(accessForPath("/payroll/overtime")).toBe("payroll.overtime");
    expect(accessForPath("/overtime")).toBe("payroll.overtime");
    expect(accessForPath("/cash-advances")).toBe("payroll.cash-advances");
    expect(accessForPath("/payroll/time-record/12")).toBe("payroll.time-record");
    expect(accessForPath("/settings/rates")).toBe("settings");
  });
  it("Payroll is shown while any sub-tab is allowed and opens the first allowed one", () => {
    const a = allowedFrom("user", { "payroll.cutoff": "deny", "payroll.overtime": "deny" });
    expect(a.payroll).toBe(true);
    expect(menuHref(a, "payroll")).toBe("/payroll/holiday-pay");
    expect(deniedRedirect(a, "payroll.cutoff")).toBe("/payroll/holiday-pay");
    const none = allowedFrom("user", Object.fromEntries(PAYROLL_SUBS.map((p) => [p.key, "deny"])));
    expect(none.payroll).toBe(false);
    expect(deniedRedirect(none, "payroll.overtime")).toBe("/");
  });
  it("an old whole-Payroll tick applies to every sub-tab without its own", () => {
    const a = allowedFrom("user", { payroll: "deny", "payroll.deductions": "allow" });
    expect(a["payroll.cutoff"]).toBe(false);
    expect(a["payroll.deductions"]).toBe(true);
    expect(allowedFrom("supervisor", { payroll: "allow" })["payroll.cashbond"]).toBe(true);
  });
});
