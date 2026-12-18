// Separated employees: everyone set to Separated / inactive has a separation date (required on the form).
// Payroll keeps them in the cutoff that contains that date (days up to it) and leaves them out of every later cutoff,
// Overtime approvals and Holiday pay. Finalized cutoffs are never changed.
import { sql } from "./db";

const g = globalThis as unknown as { __separationSetup?: Promise<unknown> };

/**
 * Gives a separation date to inactive employees saved before it was required (same as migration 0017):
 * their last day with a time record, else the end of the last payroll cutoff they were in, else the day they were last edited.
 */
export function ensureSeparationDates(): Promise<unknown> {
  g.__separationSetup ??= sql`
    update employees e set separated_on = coalesce(
      (select max((p.punched_at at time zone 'Asia/Manila')::date) from punches p where p.employee_id = e.id),
      (select max(pp.period_end) from payroll_items i join payroll_periods pp on pp.id = i.period_id where i.employee_id = e.id),
      (e.updated_at at time zone 'Asia/Manila')::date)
    where not e.active and e.separated_on is null`.catch((err) => {
    g.__separationSetup = undefined;
    throw err;
  });
  return g.__separationSetup;
}
