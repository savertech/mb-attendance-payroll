// CashBond returns (refunds when an employee resigns). Deductions themselves live on payslips.
import { sql } from "./db";

const CREATE = `
create table if not exists cashbond_returns (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id),
  amount numeric(12,2) not null check (amount > 0),
  returned_on date not null,
  note text,
  created_by uuid references accounts(id),
  created_at timestamptz not null default now()
)`; // same as supabase/migrations/0008_cashbond_returns.sql

export type CashbondReturn = { id: string; employee_id: string; amount: string; returned_on: string; note: string | null; by: string | null };

export async function loadReturns(): Promise<CashbondReturn[]> {
  try {
    return await sql<CashbondReturn[]>`
      select r.id, r.employee_id, r.amount::text, r.returned_on::text, r.note, a.display_name as by
      from cashbond_returns r left join accounts a on a.id = r.created_by order by r.returned_on, r.created_at`;
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return []; // table not created yet
    throw e;
  }
}

export async function ensureReturnsTable() {
  await sql.unsafe(CREATE);
  await sql.unsafe("create index if not exists cashbond_returns_employee on cashbond_returns (employee_id)");
}

/** Deduction types that are CashBond (any spelling, e.g. "Cash Bond"). */
export const isCashbondLabel = (label: string) => label.replace(/[^a-z]/gi, "").toLowerCase() === "cashbond";
