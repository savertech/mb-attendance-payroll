// Validation for the employee profile form (pure, unit-tested).

export interface EmployeeInput {
  employee_no: string;
  first_name: string;
  last_name: string;
  position: string | null;
  employment_status: string | null;
  store_id: string;
  shift_id: string | null;
  rest_days: number[];
  rate_type: "hourly" | "daily";
  rate: number;
  hours_per_day: number;
  minimum_wage_earner: boolean;
  device_user_id: string | null;
  sss_no: string | null;
  philhealth_no: string | null;
  pagibig_no: string | null;
  tin: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  birth_date: string | null;
  hired_on: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  active: boolean;
  separated_on: string | null;
  notes: string | null;
}

export type FormValues = Record<string, string | string[]>;

/** Plain object of the submitted values, so the form can be re-filled after an error. */
export function formValues(fd: FormData): FormValues {
  const out: FormValues = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string" || k.startsWith("$")) continue;
    if (k === "rest_days") out[k] = [...((out[k] as string[]) ?? []), v];
    else out[k] = v;
  }
  return out;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date = /^\d{4}-\d{2}-\d{2}$/;

export function parseEmployee(v: FormValues): { data: EmployeeInput } | { error: string } {
  const s = (k: string) => (typeof v[k] === "string" ? (v[k] as string).trim() : "");
  const opt = (k: string, max = 200) => {
    const x = s(k);
    return x ? x.slice(0, max) : null;
  };
  const optDate = (k: string, label: string): string | null | Error => {
    const x = s(k);
    if (!x) return null;
    return date.test(x) && !isNaN(new Date(`${x}T00:00:00Z`).getTime()) ? x : new Error(`${label} is not a valid date.`);
  };

  const employee_no = s("employee_no").toUpperCase();
  if (!/^[A-Z0-9-]{1,20}$/.test(employee_no)) return { error: "Employee no. is required (letters, numbers or dashes)." };
  const first_name = s("first_name"), last_name = s("last_name");
  if (!first_name || !last_name) return { error: "First and last name are required." };
  const store_id = s("store_id");
  if (!uuid.test(store_id)) return { error: "Choose a store." };
  const shift_id = s("shift_id");
  if (shift_id && !uuid.test(shift_id)) return { error: "Choose a valid shift." };
  const rest = (Array.isArray(v.rest_days) ? v.rest_days : v.rest_days ? [v.rest_days as string] : []).map(Number);
  if (rest.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return { error: "Invalid rest day." };
  const rate_type = s("rate_type");
  if (rate_type !== "hourly" && rate_type !== "daily") return { error: "Choose hourly or daily rate." };
  const rate = Number(s("rate"));
  if (!(rate > 0) || rate > 100000) return { error: "Enter a rate greater than 0." };
  // Only a fallback when there is no shift; the shift's paid hours always win (see effectiveHoursPerDay in payroll.ts).
  const hours_per_day = Number(s("hours_per_day") || 0);
  if (!(hours_per_day >= 0 && hours_per_day <= 24)) return { error: "Hours per day must be between 0 and 24 (only used when there is no shift)." };
  const device_user_id = opt("device_user_id", 24);
  if (device_user_id && !/^[A-Za-z0-9_-]{1,24}$/.test(device_user_id)) return { error: "Device ID can only have letters and numbers." };
  const employment_status = opt("employment_status", 60); // checked against Settings → Employment Status when saving
  const email = opt("email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Email address looks wrong." };

  const dates: Record<string, string | null> = {};
  for (const [k, label] of [["birth_date", "Birth date"], ["hired_on", "Date hired"], ["separated_on", "Separation date"]] as const) {
    const d = optDate(k, label);
    if (d instanceof Error) return { error: d.message };
    dates[k] = d;
  }
  const active = s("active") !== "0";
  // A separated employee must have a separation date: payroll keeps them in the cutoff that contains it and drops them
  // from every later cutoff (payroll, Overtime, Holiday pay).
  if (!active && !dates.separated_on) return { error: "Enter the separation date. It is required when the status is Separated / inactive." };
  if (!active && dates.hired_on && dates.separated_on! < dates.hired_on) return { error: "Separation date can't be before the date hired." };

  return {
    data: {
      employee_no, first_name: first_name.slice(0, 80), last_name: last_name.slice(0, 80), position: opt("position", 80), employment_status,
      store_id, shift_id: shift_id || null, rest_days: [...new Set(rest)].sort(),
      rate_type, rate: Math.round(rate * 100) / 100, hours_per_day,
      minimum_wage_earner: s("minimum_wage_earner") === "on" || s("minimum_wage_earner") === "1",
      device_user_id,
      sss_no: opt("sss_no", 20), philhealth_no: opt("philhealth_no", 20), pagibig_no: opt("pagibig_no", 20), tin: opt("tin", 20),
      phone: opt("phone", 30), email, address: opt("address", 300),
      birth_date: dates.birth_date, hired_on: dates.hired_on,
      emergency_contact: opt("emergency_contact", 100), emergency_phone: opt("emergency_phone", 30),
      active, separated_on: active ? null : dates.separated_on, notes: opt("notes", 1000),
    },
  };
}

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
