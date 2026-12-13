import { describe, expect, it } from "vitest";
import { formValues, parseEmployee } from "./employee-form";

const base = {
  employee_no: "e0081", first_name: " Ana ", last_name: "Cruz", store_id: "11111111-1111-1111-1111-111111111111",
  rate_type: "daily", rate: "645", hours_per_day: "8", active: "1", rest_days: ["0", "6", "0"],
};

describe("parseEmployee", () => {
  it("accepts a valid profile and normalises it", () => {
    const r = parseEmployee(base);
    if ("error" in r) throw new Error(r.error);
    expect(r.data).toMatchObject({ employee_no: "E0081", first_name: "Ana", rest_days: [0, 6], rate: 645, shift_id: null, active: true, minimum_wage_earner: false, device_user_id: null });
  });
  it("rejects missing or bad fields", () => {
    expect(parseEmployee({ ...base, first_name: "" })).toEqual({ error: "First and last name are required." });
    expect(parseEmployee({ ...base, store_id: "" })).toEqual({ error: "Choose a store." });
    expect(parseEmployee({ ...base, rate: "0" })).toEqual({ error: "Enter a rate greater than 0." });
    expect(parseEmployee({ ...base, email: "nope" })).toEqual({ error: "Email address looks wrong." });
    expect(parseEmployee({ ...base, birth_date: "2026-13-01" })).toEqual({ error: "Birth date is not a valid date." });
    expect(parseEmployee({ ...base, device_user_id: "12 34" })).toMatchObject({ error: expect.stringContaining("Device ID") });
  });
  it("separation date only kept for inactive", () => {
    const a = parseEmployee({ ...base, separated_on: "2026-12-01" });
    const b = parseEmployee({ ...base, active: "0", separated_on: "2026-12-01" });
    expect("data" in a && a.data.separated_on).toBe(null);
    expect("data" in b && b.data.separated_on).toBe("2026-12-01");
  });
  it("requires a separation date when separated / inactive", () => {
    expect(parseEmployee({ ...base, active: "0" })).toMatchObject({ error: expect.stringContaining("separation date") });
    expect(parseEmployee({ ...base, active: "0", hired_on: "2026-05-01", separated_on: "2026-04-30" })).toMatchObject({ error: expect.stringContaining("before the date hired") });
  });
  it("formValues collects repeated rest_days and skips action fields", () => {
    const fd = new FormData();
    fd.append("rest_days", "0"); fd.append("rest_days", "6"); fd.append("$ACTION_ID_x", ""); fd.append("first_name", "A");
    expect(formValues(fd)).toEqual({ rest_days: ["0", "6"], first_name: "A" });
  });
});

describe("hours per day", () => {
  it("accepts 0 (no-shift fallback = 8) and rejects out of range", () => {
    const r = parseEmployee({ ...base, hours_per_day: "0" });
    expect("data" in r && r.data.hours_per_day).toBe(0);
    expect(parseEmployee({ ...base, hours_per_day: "-1" })).toMatchObject({ error: expect.stringContaining("Hours per day") });
    expect(parseEmployee({ ...base, hours_per_day: "25" })).toMatchObject({ error: expect.stringContaining("Hours per day") });
  });
});
