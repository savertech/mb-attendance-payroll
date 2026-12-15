// Payroll cut-off rules. They live in pay groups now (Settings → Pay Groups); the default group's rules are the
// company-wide cut-offs used by reports and filters that are not tied to one group.
import { sql } from "./db";
import { type CutoffRules, type Period } from "./periods";
import { loadPayGroup } from "./pay-groups";

/** Cut-off rules of the default pay group (or of `groupId`). */
export async function loadCutoffRules(groupId?: string | null): Promise<CutoffRules> {
  return (await loadPayGroup(groupId)).rules;
}

/** Payroll periods already opened, as cut-offs (they keep their own dates), of pay group `groupId` (default group if not given). */
export async function loadPayrollCutoffs(groupId?: string | null): Promise<Period[]> {
  const id = (await loadPayGroup(groupId)).id;
  const rows = await sql<{ period_start: string; period_end: string; pay_date: string; cutoff: 1 | 2 }[]>`
    select period_start::text, period_end::text, pay_date::text, cutoff from payroll_periods
    where pay_group_id = ${id} order by period_start`;
  return rows.map((r) => ({ start: r.period_start, end: r.period_end, payDate: r.pay_date, cutoff: r.cutoff }));
}
