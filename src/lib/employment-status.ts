// Employment status of an employee (separate from active / separated).
import { sql } from "./db";

export { EMPLOYMENT_STATUSES, isEmploymentStatus, type EmploymentStatus } from "./employment-statuses";

const g = globalThis as unknown as { __empStatusCol?: Promise<unknown> };
/** Adds the employees.employment_status column if the database doesn't have it yet (same as migration 0009). */
export function ensureEmploymentStatusColumn(): Promise<unknown> {
  g.__empStatusCol ??= sql.unsafe("alter table employees add column if not exists employment_status text").catch((e) => {
    g.__empStatusCol = undefined;
    throw e;
  });
  return g.__empStatusCol;
}
