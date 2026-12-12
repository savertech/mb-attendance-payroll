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

export type CashbondRow = {
  employee_id: string; name: string; employee_no: string; active: boolean; store: string;
  period_id: string; period_start: string; period_end: string; pay_date: string; status: string; amount: string;
};

/** CashBond deducted per employee per payroll period, from the payslip deduction lines. */
export function loadCashbondRows(f: { store?: string; activeOnly?: boolean; employeeId?: string }) {
  return sql<CashbondRow[]>`
    select i.employee_id, e.first_name || ' ' || e.last_name as name, e.employee_no, e.active, s.name as store,
           p.id as period_id, p.period_start::text, p.period_end::text, p.pay_date::text, p.status, sum((d->>'amount')::numeric)::text as amount
    from payroll_items i
    join payroll_periods p on p.id = i.period_id
    join employees e on e.id = i.employee_id
    join stores s on s.id = e.store_id
    cross join lateral jsonb_array_elements(coalesce(i.details->'otherDeductions', '[]'::jsonb)) d
    where lower(regexp_replace(d->>'label', '[^A-Za-z]', '', 'g')) = 'cashbond'
      ${f.store ? sql`and e.store_id = ${f.store}` : sql``}
      ${f.activeOnly ? sql`and e.active` : sql``}
      ${f.employeeId ? sql`and e.id = ${f.employeeId}` : sql``}
    group by i.employee_id, e.first_name, e.last_name, e.employee_no, e.active, s.name, p.id, p.period_start, p.period_end, p.pay_date, p.status
    order by e.last_name, e.first_name, p.period_start`;
}
