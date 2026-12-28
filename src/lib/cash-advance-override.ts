// One-time Per cutoff amount on a cash advance (Payroll → Cash advances → Edit, "this cutoff only").
import { sql } from "./db";

const g = globalThis as unknown as { __caOverrideSetup?: Promise<unknown> };

/** Adds the columns if the database doesn't have them yet (same as migrations 0015 and 0016). */
export function ensureCashAdvanceOverride(): Promise<unknown> {
  g.__caOverrideSetup ??= (async () => {
    await sql.unsafe("alter table cash_advances add column if not exists next_installment numeric(12,2) check (next_installment is null or next_installment > 0)");
    await sql.unsafe("alter table cash_advance_payments add column if not exists one_time_installment numeric(12,2)");
    await sql.unsafe("alter table cash_advances add column if not exists next_installment_cutoff date");
  })().catch((e) => {
    g.__caOverrideSetup = undefined;
    throw e;
  });
  return g.__caOverrideSetup;
}

/** Whether the one-time amount is for this payroll period (no cutoff saved means the next payroll, as before). */
export function oneTimeApplies(a: { next_installment: number | string | null; next_installment_cutoff: string | null }, period: { period_start: string; period_end: string }): boolean {
  if (a.next_installment == null) return false;
  const c = a.next_installment_cutoff;
  return c == null || (period.period_start <= c && c <= period.period_end);
}

/** The amount to deduct in this period: the one-time amount when it is for this period, else the regular installment. */
export function installmentFor(
  a: { installment: number | string; next_installment: number | string | null; next_installment_cutoff: string | null },
  period: { period_start: string; period_end: string },
): number {
  return oneTimeApplies(a, period) ? Number(a.next_installment) : Number(a.installment);
}
