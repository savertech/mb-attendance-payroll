// One-time Per cutoff amount on a cash advance (Payroll → Cash advances → Edit, "this cutoff only").
import { sql } from "./db";

const g = globalThis as unknown as { __caOverrideSetup?: Promise<unknown> };

/** Adds the columns if the database doesn't have them yet (same as migration 0015). */
export function ensureCashAdvanceOverride(): Promise<unknown> {
  g.__caOverrideSetup ??= (async () => {
    await sql.unsafe("alter table cash_advances add column if not exists next_installment numeric(12,2) check (next_installment is null or next_installment > 0)");
    await sql.unsafe("alter table cash_advance_payments add column if not exists one_time_installment numeric(12,2)");
  })().catch((e) => {
    g.__caOverrideSetup = undefined;
    throw e;
  });
  return g.__caOverrideSetup;
}

/** The amount to deduct this cutoff: the one-time amount when set, else the regular installment. */
export function installmentFor(a: { installment: number | string; next_installment: number | string | null }): number {
  return a.next_installment != null ? Number(a.next_installment) : Number(a.installment);
}
