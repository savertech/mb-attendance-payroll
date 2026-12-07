import { sql } from "@/lib/db";
import { loadEmploymentStatuses } from "@/lib/employment-status";
import { loadOvertimeRates, loadPayRates } from "@/lib/pay-rates";

export async function formOptions() {
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`;
  const shifts = await sql<{ id: string; name: string }[]>`
    select id, name || ' (' || to_char(start_time, 'HH24:MI') || '–' || to_char(end_time, 'HH24:MI') || ')' as name
    from shifts where active order by start_time`;
  const statuses = await loadEmploymentStatuses();
  const rates = await loadPayRates();
  const otRates = await loadOvertimeRates();
  return { stores, shifts, statuses, rates, otRates };
}
