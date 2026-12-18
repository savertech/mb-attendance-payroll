// Shared insert path for punches from any source (API push, ADMS, USB file import).
import { sql } from "./db";
import type { ParsedPunch } from "./zk-import";

export interface InsertSummary {
  received: number;
  inserted: number;
  duplicates: number;
  unknownUserIds: string[]; // device IDs with no matching employee (set employees.device_user_id to link them)
  from: Date | null;
  to: Date | null;
}

export async function insertPunches(
  punches: ParsedPunch[],
  opts: { deviceId: string | null; source: "device" | "import"; method?: string; note?: string },
): Promise<InsertSummary> {
  // Dedupe within the batch first.
  const seen = new Set<string>();
  const rows = [];
  for (const p of punches) {
    const k = `${p.userId}|${p.time.getTime()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push({ device_id: opts.deviceId, device_user_id: p.userId, punched_at: p.time, method: opts.method ?? null, source: opts.source, note: opts.note ?? null });
  }
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const chunk = rows.slice(i, i + 1000);
    const res = await sql`
      insert into punches ${sql(chunk, "device_id", "device_user_id", "punched_at", "method", "source", "note")}
      on conflict (device_user_id, punched_at) do nothing
      returning id`;
    inserted += res.length;
  }
  // Link to employees by enrolment ID (device_user_id), falling back to employee number.
  await sql`
    update punches p set employee_id = e.id
    from employees e
    where p.employee_id is null and e.active
      and (p.device_user_id = e.device_user_id or (e.device_user_id is null and p.device_user_id = e.employee_no))`;
  const ids = [...new Set(rows.map((r) => r.device_user_id))];
  const known = ids.length
    ? await sql<{ id: string }[]>`
        select coalesce(device_user_id, employee_no) as id from employees
        where device_user_id = any(${ids}) or employee_no = any(${ids})`
    : [];
  const knownSet = new Set(known.map((k) => k.id));
  const times = rows.map((r) => r.punched_at.getTime());
  return {
    received: punches.length,
    inserted,
    duplicates: punches.length - inserted,
    unknownUserIds: ids.filter((id) => !knownSet.has(id)).sort(),
    from: times.length ? new Date(Math.min(...times)) : null,
    to: times.length ? new Date(Math.max(...times)) : null,
  };
}
