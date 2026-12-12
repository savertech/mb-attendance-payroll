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

// Settings → Holidays columns. Same as migration 0014.
const HOLIDAY_COLS = `
alter table holidays add column if not exists rate numeric(12,2);
alter table holidays add column if not exists rate_kind text not null default 'amount';
alter table holidays add column if not exists show_on_calendar boolean not null default true`;

const g = globalThis as unknown as { __holidayPayReady?: Promise<void> | null };
export function ensureHolidayPayTable() {
  g.__holidayPayReady ??= sql.unsafe(CREATE).then(() => sql.unsafe(ADD_AMOUNT)).then(() => sql.unsafe(HOLIDAY_COLS)).then(() => undefined, (e) => { g.__holidayPayReady = null; throw e; });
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

/** Suggested holiday pay for one employee-day from the holiday's rate: a peso amount, or a percent of the daily pay. */
export function suggestedHolidayPay(h: { rate: string | number | null; rate_kind: string }, e: { rate_type: string; rate: string | number; hours_per_day: string | number }) {
  if (h.rate === null || h.rate === "" || !(Number(h.rate) > 0)) return null;
  if (h.rate_kind !== "percent") return Number(h.rate);
  const daily = e.rate_type === "daily" ? Number(e.rate) : Number(e.rate) * (Number(e.hours_per_day) > 0 ? Number(e.hours_per_day) : 8);
  return Math.round(daily * Number(h.rate)) / 100;
}
