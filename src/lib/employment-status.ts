// Employment statuses (Settings → Employment Status) and the employees.employment_status column.
import { sql } from "./db";
import { DEFAULT_EMPLOYMENT_STATUSES } from "./employment-statuses";

const g = globalThis as unknown as { __empStatusSetup?: Promise<unknown> };

/** Adds the column and the list table if the database doesn't have them yet (same as migrations 0009 and 0010). */
export function ensureEmploymentStatusColumn(): Promise<unknown> {
  g.__empStatusSetup ??= (async () => {
    await sql.unsafe("alter table employees add column if not exists employment_status text");
    const [{ exists }] = await sql<{ exists: boolean }[]>`select to_regclass('employment_statuses') is not null as exists`;
    if (!exists) {
      await sql.unsafe("create table if not exists employment_statuses (name text primary key, created_at timestamptz not null default now())");
      // Start with the standard list plus anything employees already have.
      await sql`
        insert into employment_statuses (name, created_at)
        select x.name, now() + x.n * interval '1 millisecond' from unnest(${[...DEFAULT_EMPLOYMENT_STATUSES]}::text[]) with ordinality as x(name, n)
        on conflict do nothing`;
      await sql`insert into employment_statuses (name, created_at) select distinct employment_status, now() + interval '1 second' from employees where employment_status is not null on conflict do nothing`;
      // (statuses already on employees, if any, come after the standard ones)
    }
  })().catch((e) => {
    g.__empStatusSetup = undefined;
    throw e;
  });
  return g.__empStatusSetup;
}

/** The statuses to choose from, in the order they were added. */
export async function loadEmploymentStatuses(): Promise<string[]> {
  await ensureEmploymentStatusColumn();
  const rows = await sql<{ name: string }[]>`select name from employment_statuses order by created_at, name`;
  return rows.map((r) => r.name);
}
