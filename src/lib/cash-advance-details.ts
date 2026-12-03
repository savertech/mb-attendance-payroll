import { sql } from "@/lib/db";

export type Advance = {
  id: string; employee_id: string; granted_on: string; amount: number; installment: number;
  balance: number; status: string; note: string | null; paid: number;
};
export type Payment = {
  cash_advance_id: string; employee_id: string; period_id: string; period_start: string; period_end: string;
  pay_date: string; period_status: string; amount: number;
};

/** Cash advances with what was paid on finalized payrolls, plus installments sitting on draft payrolls. */
export async function loadCashAdvanceDetails(opts: { store?: string; employeeId?: string }) {
  const { store, employeeId } = opts;
  const [advances, paid, pending] = await Promise.all([
    sql<{ id: string; employee_id: string; granted_on: string; amount: string; installment: string; balance: string; status: string; note: string | null }[]>`
      select c.id, c.employee_id, c.granted_on::text, c.amount::text, c.installment::text, c.balance::text, c.status, c.note
      from cash_advances c join employees e on e.id = c.employee_id
      where true ${store ? sql`and e.store_id = ${store}` : sql``} ${employeeId ? sql`and c.employee_id = ${employeeId}` : sql``}
      order by c.granted_on, c.id`,
    sql<{ cash_advance_id: string; employee_id: string; period_id: string; period_start: string; period_end: string; pay_date: string; period_status: string; amount: string }[]>`
      select p.cash_advance_id, i.employee_id, pp.id as period_id, pp.period_start::text, pp.period_end::text, pp.pay_date::text,
             pp.status as period_status, p.amount::text
      from cash_advance_payments p join payroll_items i on i.id = p.payroll_item_id
      join payroll_periods pp on pp.id = i.period_id join employees e on e.id = i.employee_id
      where true ${store ? sql`and e.store_id = ${store}` : sql``} ${employeeId ? sql`and i.employee_id = ${employeeId}` : sql``}
      order by pp.period_start`,
    // Installments computed on payrolls that are not finalized yet (not taken off the balance).
    sql<{ cash_advance_id: string; employee_id: string; period_id: string; period_start: string; period_end: string; pay_date: string; period_status: string; amount: string }[]>`
      select x.id as cash_advance_id, i.employee_id, pp.id as period_id, pp.period_start::text, pp.period_end::text, pp.pay_date::text,
             pp.status as period_status, (x.amount)::text as amount
      from payroll_items i join payroll_periods pp on pp.id = i.period_id and pp.status = 'draft'
      join employees e on e.id = i.employee_id
      cross join lateral jsonb_to_recordset(coalesce(i.details->'cashAdvances', '[]'::jsonb)) as x(id uuid, amount numeric)
      where true ${store ? sql`and e.store_id = ${store}` : sql``} ${employeeId ? sql`and i.employee_id = ${employeeId}` : sql``}
      order by pp.period_start`,
  ]);
  const toPay = (r: (typeof paid)[number]): Payment => ({ ...r, amount: Number(r.amount) });
  const payments = paid.map(toPay);
  const paidBy = new Map<string, number>();
  for (const p of payments) paidBy.set(p.cash_advance_id, (paidBy.get(p.cash_advance_id) ?? 0) + p.amount);
  const list: Advance[] = advances.map((a) => ({
    ...a, amount: Number(a.amount), installment: Number(a.installment), balance: Number(a.balance), paid: paidBy.get(a.id) ?? 0,
  }));
  return { advances: list, payments, pending: pending.map(toPay) };
}

export type EmployeeSummary = {
  count: number; granted: number; paid: number; balance: number; pending: number; active: number; lastGranted: string | null;
};

/** Totals for one employee's advances. Cancelled advances are left out of granted and balance. */
export function summarize(advances: Advance[], pending: Payment[]): EmployeeSummary {
  const live = advances.filter((a) => a.status !== "cancelled");
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    count: live.length,
    granted: r2(live.reduce((t, a) => t + a.amount, 0)),
    paid: r2(advances.reduce((t, a) => t + a.paid, 0)),
    balance: r2(advances.filter((a) => a.status === "active").reduce((t, a) => t + a.balance, 0)),
    pending: r2(pending.reduce((t, p) => t + p.amount, 0)),
    active: advances.filter((a) => a.status === "active").length,
    lastGranted: live.length ? live[live.length - 1].granted_on : null,
  };
}
