// Stored payroll cut-off rules (Settings → Payroll Cut-off). Defaults apply until someone saves.
import { sql } from "./db";
import { DEFAULT_RULES, type CutoffRules, type Period } from "./periods";

type Row = { first_start_day: number; first_end_day: number; pay1_day: number; pay1_next_month: boolean; pay2_day: number; pay2_next_month: boolean };

const CREATE = `
create table if not exists payroll_cutoff_settings (
  id smallint primary key default 1 check (id = 1),
  first_start_day smallint not null default 1,
  first_end_day smallint not null default 15,
  pay1_day smallint not null default 15,
  pay1_next_month boolean not null default false,
  pay2_day smallint not null default 30,
  pay2_next_month boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id)
)`; // same as supabase/migrations/0007_cutoff_settings.sql

export async function loadCutoffRules(): Promise<CutoffRules> {
  try {
    const [r] = await sql<Row[]>`
      select first_start_day, first_end_day, pay1_day, pay1_next_month, pay2_day, pay2_next_month from payroll_cutoff_settings where id = 1`;
    if (!r) return DEFAULT_RULES;
    return {
      firstStartDay: r.first_start_day, firstEndDay: r.first_end_day,
      pay1Day: r.pay1_day, pay1NextMonth: r.pay1_next_month,
      pay2Day: r.pay2_day, pay2NextMonth: r.pay2_next_month,
    };
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return DEFAULT_RULES; // table not created yet
    throw e;
  }
}

export async function saveCutoffRules(r: CutoffRules, accountId: string) {
  await sql.unsafe(CREATE);
  await sql`
    insert into payroll_cutoff_settings (id, first_start_day, first_end_day, pay1_day, pay1_next_month, pay2_day, pay2_next_month, updated_at, updated_by)
    values (1, ${r.firstStartDay}, ${r.firstEndDay}, ${r.pay1Day}, ${r.pay1NextMonth}, ${r.pay2Day}, ${r.pay2NextMonth}, now(), ${accountId})
    on conflict (id) do update set first_start_day = excluded.first_start_day, first_end_day = excluded.first_end_day,
      pay1_day = excluded.pay1_day, pay1_next_month = excluded.pay1_next_month, pay2_day = excluded.pay2_day,
      pay2_next_month = excluded.pay2_next_month, updated_at = now(), updated_by = excluded.updated_by`;
}

/** Payroll periods already opened, as cut-offs (they keep their own dates). */
export async function loadPayrollCutoffs(): Promise<Period[]> {
  const rows = await sql<{ period_start: string; period_end: string; pay_date: string; cutoff: 1 | 2 }[]>`
    select period_start::text, period_end::text, pay_date::text, cutoff from payroll_periods order by period_start`;
  return rows.map((r) => ({ start: r.period_start, end: r.period_end, payDate: r.pay_date, cutoff: r.cutoff }));
}
