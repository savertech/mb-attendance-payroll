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

// Holiday pay is an amount entered per employee-day (no automatic rate). Same as migration 0013.
const ADD_AMOUNT = `alter table holiday_pay_approvals add column if not exists amount numeric(12,2) not null default 0`;

const g = globalThis as unknown as { __holidayPayReady?: Promise<void> | null };
export function ensureHolidayPayTable() {
  g.__holidayPayReady ??= sql.unsafe(CREATE).then(() => sql.unsafe(ADD_AMOUNT)).then(() => undefined, (e) => { g.__holidayPayReady = null; throw e; });
  return g.__holidayPayReady;
}

export type HolidayDecision = { employee_id: string; work_date: string; status: "approved" | "rejected"; amount: number };

/** Decisions in a date range. */
export async function loadHolidayDecisions(from: string, to: string): Promise<HolidayDecision[]> {
  await ensureHolidayPayTable();
  const rows = await sql<{ employee_id: string; work_date: string; status: "approved" | "rejected"; amount: string }[]>`
    select employee_id, work_date::text, status, amount::text from holiday_pay_approvals where work_date between ${from}::date and ${to}::date`;
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}
