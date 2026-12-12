import { sql } from "@/lib/db";
import { loadEmploymentStatuses } from "@/lib/employment-status";
import { loadOvertimeRates, loadPayRates } from "@/lib/pay-rates";
import { loadShiftStores } from "@/lib/shift-stores";

export async function formOptions() {
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`;
  const limits = await loadShiftStores();
  const shifts = (await sql<{ id: string; name: string }[]>`
    select id, name || ' (' || to_char(start_time, 'HH24:MI') || '–' || to_char(end_time, 'HH24:MI') || ')' as name
    from shifts where active order by start_time`)
    // stores = the stores the shift is set for (Settings → Stores & Shifts); empty = all stores.
    .map((s) => ({ ...s, stores: limits.get(s.id) ?? [] }));
  const statuses = await loadEmploymentStatuses();
  const rates = await loadPayRates();
  const otRates = await loadOvertimeRates();
  return { stores, shifts, statuses, rates, otRates };
}
