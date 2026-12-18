// "Needs recompute" check for a draft payroll: works the payroll out again from today's data (without saving)
// and compares it with what the last compute saved. Any difference means something that affects this cutoff
// changed since then: overtime approvals, holiday pay, deductions (incl. CashBond), cash advances, schedule /
// duty days, time records, or the employee's rate, store or status.
import { isCashbondLabel } from "./cashbond";

export type ChangeCategory =
  | "Overtime" | "Holiday pay" | "Deductions" | "CashBond" | "Cash advances" | "Schedule / duty days"
  | "Time records" | "Employees in this cutoff" | "Rate / pay settings" | "Gov't contributions / tax";

export interface EmployeeChange { employeeId: string; name: string; categories: ChangeCategory[]; lines: string[] }

export interface PayrollChanges {
  employees: EmployeeChange[];
  /** Number of employees affected per kind of change, in a fixed order. */
  categories: { category: ChangeCategory; employees: number }[];
  totals: { grossBefore: number; grossAfter: number; netBefore: number; netAfter: number };
}

export interface ItemSnapshot {
  employee_id: string;
  store_id: string;
  basic_pay: number | string; late_undertime_deduction: number | string; holiday_pay: number | string;
  overtime_pay: number | string; night_diff_pay: number | string; premium_pay: number | string; gross_pay: number | string;
  sss_ee: number | string; philhealth_ee: number | string; pagibig_ee: number | string; withholding_tax: number | string;
  cash_advance_total: number | string; net_pay: number | string;
  details: { otherDeductions?: { label: string; amount: number; remarks?: string | null }[] } | Record<string, unknown>;
}

export interface DaySnapshot {
  employee_id: string; work_date: string; status: string; time_in: Date | string | null; time_out: Date | string | null;
  scheduled_minutes: number; late_minutes: number; undertime_minutes: number; overtime_approved_minutes: number;
}

const ORDER: ChangeCategory[] = [
  "Overtime", "Holiday pay", "Deductions", "CashBond", "Cash advances", "Schedule / duty days", "Time records",
  "Employees in this cutoff", "Rate / pay settings", "Gov't contributions / tax",
];

const n = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
const peso = (v: number) => `₱${v.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
const time = (t: Date | string | null) =>
  t ? new Date(t).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }) : "none";
const ms = (t: Date | string | null) => (t ? new Date(t).getTime() : null);
const mins = (m: number) => (m === 0 ? "0" : m % 60 === 0 ? `${m / 60}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const STATUS: Record<string, string> = { present: "present", absent: "absent", incomplete: "one punch only", day_off: "day off", leave: "leave" };

/** Compare the saved payroll (before) with a fresh computation (after). Pure, so it can be tested. */
export function diffPayroll(
  before: { items: ItemSnapshot[]; days: DaySnapshot[] },
  after: { items: ItemSnapshot[]; days: DaySnapshot[] },
  names: Map<string, string>,
): PayrollChanges {
  const beforeItems = new Map(before.items.map((i) => [i.employee_id, i]));
  const afterItems = new Map(after.items.map((i) => [i.employee_id, i]));
  const dayKey = (d: DaySnapshot) => `${d.employee_id}|${d.work_date}`;
  const beforeDays = new Map(before.days.map((d) => [dayKey(d), d]));
  const afterDaysBy = new Map<string, DaySnapshot[]>();
  for (const d of after.days) (afterDaysBy.get(d.employee_id) ?? afterDaysBy.set(d.employee_id, []).get(d.employee_id)!).push(d);

  const out: EmployeeChange[] = [];
  const ids = [...new Set([...beforeItems.keys(), ...afterItems.keys()])];
  for (const id of ids) {
    const b = beforeItems.get(id), a = afterItems.get(id);
    const cats = new Set<ChangeCategory>();
    const lines: string[] = [];
    const add = (c: ChangeCategory, line: string) => { cats.add(c); lines.push(line); };

    if (!b && a) {
      add("Employees in this cutoff", `Now included in this cutoff (new, reactivated or separation date changed). Net pay ${peso(n(a.net_pay))}.`);
    } else if (b && !a) {
      add("Employees in this cutoff", `No longer included in this cutoff (separated, set inactive or deleted). Was net pay ${peso(n(b.net_pay))}.`);
    } else if (a && b) {
      // Day by day: time records, schedule and approved overtime.
      let dayChanges = 0;
      for (const ad of (afterDaysBy.get(id) ?? []).sort((x, y) => x.work_date.localeCompare(y.work_date))) {
        const bd = beforeDays.get(dayKey(ad));
        if (!bd) continue;
        const d = day(ad.work_date);
        if (bd.overtime_approved_minutes !== ad.overtime_approved_minutes) {
          dayChanges++;
          add("Overtime", `${d}: approved overtime ${mins(bd.overtime_approved_minutes)} → ${mins(ad.overtime_approved_minutes)}`);
        }
        const offChanged = (bd.status === "day_off") !== (ad.status === "day_off") || bd.scheduled_minutes !== ad.scheduled_minutes;
        if (offChanged) {
          dayChanges++;
          add("Schedule / duty days", bd.status === "day_off" || ad.status === "day_off"
            ? `${d}: ${bd.status === "day_off" ? "day off" : "duty day"} → ${ad.status === "day_off" ? "day off" : "duty day"}`
            : `${d}: shift hours ${mins(bd.scheduled_minutes)} → ${mins(ad.scheduled_minutes)}`);
        }
        const inChanged = ms(bd.time_in) !== ms(ad.time_in), outChanged = ms(bd.time_out) !== ms(ad.time_out);
        if (inChanged || outChanged) {
          dayChanges++;
          const parts = [
            inChanged ? `time in ${time(bd.time_in)} → ${time(ad.time_in)}` : "",
            outChanged ? `time out ${time(bd.time_out)} → ${time(ad.time_out)}` : "",
          ].filter(Boolean).join(", ");
          add("Time records", `${d}: ${parts}${bd.status !== ad.status ? ` (${STATUS[bd.status] ?? bd.status} → ${STATUS[ad.status] ?? ad.status})` : ""}`);
        } else if (!offChanged && bd.status !== ad.status) {
          dayChanges++;
          add("Time records", `${d}: ${STATUS[bd.status] ?? bd.status} → ${STATUS[ad.status] ?? ad.status}`);
        } else if (!offChanged && (bd.late_minutes !== ad.late_minutes || bd.undertime_minutes !== ad.undertime_minutes)) {
          dayChanges++;
          add("Schedule / duty days", `${d}: late ${mins(bd.late_minutes)} → ${mins(ad.late_minutes)}, undertime ${mins(bd.undertime_minutes)} → ${mins(ad.undertime_minutes)} (shift or grace changed)`);
        }
      }

      if (n(b.holiday_pay) !== n(a.holiday_pay)) add("Holiday pay", `Holiday pay ${peso(n(b.holiday_pay))} → ${peso(n(a.holiday_pay))}`);

      // Other deductions, line by line (CashBond is one of them).
      type D = { label: string; amount: number; remarks?: string | null };
      const list = (x: ItemSnapshot) => ((x.details as { otherDeductions?: D[] }).otherDeductions ?? []);
      const group = (xs: D[]) => {
        const m = new Map<string, D[]>();
        for (const x of xs) (m.get(x.label) ?? m.set(x.label, []).get(x.label)!).push(x);
        return m;
      };
      const bd = group(list(b)), ad = group(list(a));
      for (const label of new Set([...bd.keys(), ...ad.keys()])) {
        const bs = bd.get(label) ?? [], as = ad.get(label) ?? [];
        const bt = n(bs.reduce((s, x) => s + Number(x.amount), 0)), at = n(as.reduce((s, x) => s + Number(x.amount), 0));
        const cat: ChangeCategory = isCashbondLabel(label) ? "CashBond" : "Deductions";
        if (!bs.length) add(cat, `${label} added: ${peso(at)}`);
        else if (!as.length) add(cat, `${label} removed (was ${peso(bt)})`);
        else if (bt !== at) add(cat, `${label} ${peso(bt)} → ${peso(at)}`);
        else {
          const r = (xs: D[]) => xs.map((x) => x.remarks ?? "").sort().join("|");
          if (r(bs) !== r(as)) add(cat, `${label}: remarks changed`);
        }
      }

      if (n(b.cash_advance_total) !== n(a.cash_advance_total)) add("Cash advances", `Cash advance deduction ${peso(n(b.cash_advance_total))} → ${peso(n(a.cash_advance_total))}`);

      if (a.store_id !== b.store_id) add("Rate / pay settings", "Store changed");
      // Pay moved with no day, overtime or holiday change behind it: the rate or pay settings changed.
      const earnings = (x: ItemSnapshot) => n(n(x.basic_pay) - n(x.late_undertime_deduction) + n(x.overtime_pay) + n(x.night_diff_pay) + n(x.premium_pay));
      if (earnings(b) !== earnings(a) && dayChanges === 0) {
        add("Rate / pay settings", `Standard pay ${peso(n(b.basic_pay))} → ${peso(n(a.basic_pay))}${n(b.overtime_pay) !== n(a.overtime_pay) ? `, overtime pay ${peso(n(b.overtime_pay))} → ${peso(n(a.overtime_pay))}` : ""} (rate, overtime rate or hours per day changed)`);
      }
      const gov = (x: ItemSnapshot) => n(n(x.sss_ee) + n(x.philhealth_ee) + n(x.pagibig_ee) + n(x.withholding_tax));
      if (gov(b) !== gov(a) && cats.size === 0) add("Gov't contributions / tax", `SSS, PhilHealth, Pag-IBIG and tax ${peso(gov(b))} → ${peso(gov(a))}`);
      if (lines.length === 0) continue;
      if (n(b.gross_pay) !== n(a.gross_pay)) lines.push(`Gross pay ${peso(n(b.gross_pay))} → ${peso(n(a.gross_pay))}`);
      lines.push(n(b.net_pay) !== n(a.net_pay) ? `Net pay ${peso(n(b.net_pay))} → ${peso(n(a.net_pay))}` : "Net pay unchanged");
    }
    if (lines.length) out.push({ employeeId: id, name: names.get(id) ?? "Unknown employee", categories: ORDER.filter((c) => cats.has(c)), lines });
  }
  out.sort((x, y) => x.name.localeCompare(y.name));
  const sum = (xs: ItemSnapshot[], k: "gross_pay" | "net_pay") => n(xs.reduce((s, x) => s + n(x[k]), 0));
  return {
    employees: out,
    categories: ORDER.map((category) => ({ category, employees: out.filter((e) => e.categories.includes(category)).length })).filter((c) => c.employees > 0),
    totals: {
      grossBefore: sum(before.items, "gross_pay"), grossAfter: sum(after.items, "gross_pay"),
      netBefore: sum(before.items, "net_pay"), netAfter: sum(after.items, "net_pay"),
    },
  };
}
