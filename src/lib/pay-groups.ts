// Pay groups (Settings → Pay Groups): each has its own cut-off days and pay days, semi-monthly or weekly.
// An employee is in their own pay group if one is set on their profile, else their store's, else the default group.
import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "./db";
import { DEFAULT_RULES, type CutoffRules } from "./periods";

export interface PayGroup {
  id: string;
  name: string;
  isDefault: boolean;
  rules: CutoffRules;
}

type Row = {
  id: string; name: string; is_default: boolean; kind: "semi_monthly" | "weekly";
  first_start_day: number; first_end_day: number; pay1_day: number; pay1_next_month: boolean; pay2_day: number; pay2_next_month: boolean;
  week_start_day: number; pay_weekday: number; pay_weeks_later: number;
};

// Same steps as supabase/migrations/0033_pay_groups.sql. Skipped when it has run already.
const g = globalThis as unknown as { __payGroupsSetup?: Promise<unknown> };
export function ensurePayGroups(): Promise<unknown> {
  g.__payGroupsSetup ??= (async () => {
    const [done] = await sql<{ ok: boolean }[]>`
      select exists (select 1 from information_schema.columns where table_schema = current_schema()
                     and table_name = 'payroll_periods' and column_name = 'pay_group_id' and is_nullable = 'NO') as ok`;
    if (done?.ok) return;
    const file = path.join(process.cwd(), "supabase", "migrations", "0033_pay_groups.sql");
    await sql.unsafe(readFileSync(file, "utf8"));
  })().catch((e) => {
    g.__payGroupsSetup = undefined;
    throw e;
  });
  return g.__payGroupsSetup;
}

const toGroup = (r: Row): PayGroup => ({
  id: r.id, name: r.name, isDefault: r.is_default,
  rules: r.kind === "weekly"
    ? { ...DEFAULT_RULES, kind: "weekly", weekStartDay: r.week_start_day, payWeekday: r.pay_weekday, payWeeksLater: r.pay_weeks_later }
    : { firstStartDay: r.first_start_day, firstEndDay: r.first_end_day, pay1Day: r.pay1_day, pay1NextMonth: r.pay1_next_month, pay2Day: r.pay2_day, pay2NextMonth: r.pay2_next_month },
});

/** All pay groups, the default first, then by name. */
export async function loadPayGroups(): Promise<PayGroup[]> {
  await ensurePayGroups();
  const rows = await sql<Row[]>`
    select id, name, is_default, kind, first_start_day, first_end_day, pay1_day, pay1_next_month, pay2_day, pay2_next_month,
           week_start_day, pay_weekday, pay_weeks_later
    from pay_groups order by is_default desc, lower(name)`;
  return rows.map(toGroup);
}

/** The group with this id, or the default group when the id is missing or unknown. */
export async function loadPayGroup(id?: string | null): Promise<PayGroup> {
  const all = await loadPayGroups();
  return all.find((x) => x.id === id) ?? all.find((x) => x.isDefault) ?? all[0];
}

/** SQL for an employee's pay group id, given aliases `e` (employees) and `st` (stores). */
export const EMPLOYEE_PAY_GROUP = "coalesce(e.pay_group_id, st.pay_group_id, (select id from pay_groups where is_default))";

export function kindLabel(r: CutoffRules): string {
  return r.kind === "weekly" ? "Weekly" : "Semi-monthly";
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekdayName = (n: number) => WEEKDAYS[n] ?? "";
const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** "11th–25th and 26th–10th, paid 30th and 15th" style summary of a group's rules. */
export function rulesSummary(r: CutoffRules): string {
  if (r.kind === "weekly") {
    const start = r.weekStartDay ?? 1;
    const later = r.payWeeksLater ? ` (${r.payWeeksLater} week${r.payWeeksLater > 1 ? "s" : ""} later)` : "";
    return `${weekdayName(start)} to ${weekdayName((start + 6) % 7)}, paid ${weekdayName(r.payWeekday ?? 6)}${later}`;
  }
  const secondEnd = r.firstStartDay === 1 ? "end of month" : ord(r.firstStartDay - 1);
  const pd = (d: number, next: boolean) => `${ord(d)}${next ? " of next month" : ""}`;
  return `${ord(r.firstStartDay)}–${ord(r.firstEndDay)} paid ${pd(r.pay1Day, r.pay1NextMonth)}; ${ord(r.firstEndDay + 1)}–${secondEnd} paid ${pd(r.pay2Day, r.pay2NextMonth)}`;
}
