// Cash advance approval (Role Access "Approved/Reject CA"): status 'pending' until approved ('active') or 'rejected'.
import { sql } from "./db";

const g = globalThis as unknown as { __caApprovalSetup?: Promise<unknown> };

/** Same as migration 0021 for cash_advances: allows 'pending' and 'rejected' and adds who decided. */
export function ensureCashAdvanceApproval(): Promise<unknown> {
  g.__caApprovalSetup ??= (async () => {
    const [r] = await sql<{ def: string | null }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'cash_advances_status_check'`;
    if (!r?.def?.includes("pending")) {
      await sql.unsafe("alter table cash_advances drop constraint if exists cash_advances_status_check");
      await sql.unsafe("alter table cash_advances add constraint cash_advances_status_check check (status in ('pending','active','paid','cancelled','rejected'))");
    }
    await sql.unsafe("alter table cash_advances add column if not exists decided_by uuid references accounts(id) on delete set null");
    await sql.unsafe("alter table cash_advances add column if not exists decided_at timestamptz");
  })().catch((e) => {
    g.__caApprovalSetup = undefined;
    throw e;
  });
  return g.__caApprovalSetup;
}
