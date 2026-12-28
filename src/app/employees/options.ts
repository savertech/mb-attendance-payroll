import { sql } from "@/lib/db";
import { loadEmploymentStatuses } from "@/lib/employment-status";
import { loadOvertimeRates, loadPayRates } from "@/lib/pay-rates";
import { loadShiftStores } from "@/lib/shift-stores";
import { loadPayGroups } from "@/lib/pay-groups";

export async function formOptions() {
  const payGroups = (await loadPayGroups()).map((g) => ({ id: g.id, name: g.name, isDefault: g.isDefault }));
  // payGroupId = the store's pay group (null = default group); employees follow it unless their profile picks another.
  const stores = await sql<{ id: string; name: string; payGroupId: string | null }[]>`
    select id, name, pay_group_id::text as "payGroupId" from stores where active order by name`;
  const limits = await loadShiftStores();
  const shifts = (await sql<{ id: string; name: string }[]>`
    select id, name || ' (' || to_char(start_time, 'HH24:MI') || '–' || to_char(end_time, 'HH24:MI') || ')' as name
    from shifts where active order by start_time`)
    // stores = the stores the shift is set for (Settings → Stores & Shifts); empty = all stores.
    .map((s) => ({ ...s, stores: limits.get(s.id) ?? [] }));
  const statuses = await loadEmploymentStatuses();
  const rates = await loadPayRates();
  const otRates = await loadOvertimeRates();
  return { stores, shifts, statuses, rates, otRates, payGroups };
}
