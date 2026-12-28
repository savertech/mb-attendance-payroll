import { describe, expect, it } from "vitest";
import { diffPayroll, type DaySnapshot, type ItemSnapshot } from "./payroll-changes";

const item = (over: Partial<ItemSnapshot> = {}): ItemSnapshot => ({
  employee_id: "e1", store_id: "s1", basic_pay: "5000.00", late_undertime_deduction: "0", holiday_pay: "0", overtime_pay: "0",
  night_diff_pay: "0", premium_pay: "0", gross_pay: "5000.00", sss_ee: "250", philhealth_ee: "125", pagibig_ee: "100",
  withholding_tax: "0", cash_advance_total: "0", net_pay: "4525.00", details: { otherDeductions: [] }, ...over,
});
const day = (over: Partial<DaySnapshot> = {}): DaySnapshot => ({
  employee_id: "e1", work_date: "2026-12-03", status: "present", time_in: new Date("2026-12-03T00:00:00Z"),
  time_out: new Date("2026-12-03T09:00:00Z"), scheduled_minutes: 480, late_minutes: 0, undertime_minutes: 0,
  overtime_approved_minutes: 0, ...over,
});
const names = new Map([["e1", "Juan Cruz"], ["e2", "Ana Reyes"]]);

describe("diffPayroll", () => {
  it("finds nothing when the data is the same (numbers as text vs numbers)", () => {
    const r = diffPayroll({ items: [item()], days: [day()] }, { items: [item({ gross_pay: 5000, net_pay: 4525 })], days: [day({ time_in: "2026-12-03T00:00:00.000Z" })] }, names);
    expect(r.employees).toEqual([]);
  });

  it("reports approved overtime with the pay effect", () => {
    const r = diffPayroll(
      { items: [item()], days: [day()] },
      { items: [item({ overtime_pay: 312.5, gross_pay: 5312.5, net_pay: 4837.5 })], days: [day({ overtime_approved_minutes: 120 })] },
      names,
    );
    expect(r.categories).toEqual([{ category: "Overtime", employees: 1 }]);
    expect(r.employees[0].lines[0]).toContain("approved overtime 0 → 2h");
    expect(r.employees[0].lines.at(-1)).toContain("Net pay ₱4,525.00 → ₱4,837.50");
    expect(r.totals.netAfter).toBe(4837.5);
  });

  it("reports deductions, CashBond, cash advances and holiday pay", () => {
    const r = diffPayroll(
      { items: [item({ details: { otherDeductions: [{ label: "CashBond", amount: 100 }, { label: "Uniform", amount: 200 }] } })], days: [] },
      { items: [item({ holiday_pay: 500, cash_advance_total: 300, details: { otherDeductions: [{ label: "CashBond", amount: 150 }, { label: "Shortage", amount: 50 }] } })], days: [] },
      names,
    );
    expect(r.employees[0].categories).toEqual(["Holiday pay", "Deductions", "CashBond", "Cash advances"]);
    expect(r.employees[0].lines).toEqual(expect.arrayContaining([
      "Holiday pay ₱0.00 → ₱500.00", "CashBond ₱100.00 → ₱150.00", "Uniform removed (was ₱200.00)",
      "Shortage added: ₱50.00", "Cash advance deduction ₱0.00 → ₱300.00",
    ]));
  });

  it("reports schedule, time record and rate changes", () => {
    const r = diffPayroll(
      { items: [item(), item({ employee_id: "e2" })], days: [day(), day({ work_date: "2026-12-04" })] },
      {
        items: [item({ gross_pay: 4800 }), item({ employee_id: "e2", basic_pay: 5500, gross_pay: 5500 })],
        days: [day({ time_in: new Date("2026-12-03T00:30:00Z"), late_minutes: 30 }), day({ work_date: "2026-12-04", status: "day_off", scheduled_minutes: 0 })],
      },
      names,
    );
    const juan = r.employees.find((e) => e.name === "Juan Cruz")!;
    expect(juan.categories).toEqual(["Schedule / duty days", "Time records"]);
    expect(juan.lines.join("\n")).toMatch(/Dec 3: time in 8:00 AM → 8:30 AM/);
    expect(juan.lines.join("\n")).toMatch(/Dec 4: duty day → day off/);
    const ana = r.employees.find((e) => e.name === "Ana Reyes")!;
    expect(ana.categories).toEqual(["Rate / pay settings"]);
  });

  it("reports employees added to or dropped from the cutoff", () => {
    const r = diffPayroll({ items: [item()], days: [] }, { items: [item({ employee_id: "e2" })], days: [] }, names);
    expect(r.categories).toEqual([{ category: "Employees in this cutoff", employees: 2 }]);
    expect(r.totals).toEqual({ grossBefore: 5000, grossAfter: 5000, netBefore: 4525, netAfter: 4525 });
  });
});
