// Holiday pay approvals (Payroll → Holiday pay). Holiday rates apply only to approved employee-days.
import { sql } from "./db";

const CREATE = `
create table if not exists holiday_pay_approvals (
  employee_id uuid not null references employees(id) on delete cascade,
  work_date date not null,
  status text not null check (status in ('approved','rejected')),
  decided_at timestamptz not null default now(),
  decided_by uuid references accounts(id),
  primary key (employee_id, work_date)
)`; // same as supabase/migrations/0012_holiday_pay_approvals.sql

let ready: Promise<void> | null = null;
export function ensureHolidayPayTable() {
  ready ??= sql.unsafe(CREATE).then(() => undefined, (e) => { ready = null; throw e; });
  return ready;
}

export type HolidayDecision = { employee_id: string; work_date: string; status: "approved" | "rejected" };

/** Decisions in a date range ([] if the table doesn't exist yet). */
export async function loadHolidayDecisions(from: string, to: string): Promise<HolidayDecision[]> {
  try {
    return await sql<HolidayDecision[]>`
      select employee_id, work_date::text, status from holiday_pay_approvals where work_date between ${from}::date and ${to}::date`;
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return [];
    throw e;
  }
}
