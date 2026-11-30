// Device-agnostic punch ingestion.
// Any terminal or store-side agent POSTs here with its serial and key:
//   POST /api/punches   header: x-device-key: <key>
//   { "serial": "ABC123", "punches": [{ "userId": "1001", "time": "2026-12-01T08:02:11+08:00", "method": "face" }] }
// Duplicates (same user + time) are ignored, so devices can safely resend after an outage.
import { createHash, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

interface Body {
  serial?: string;
  punches?: { userId?: string; time?: string; method?: string }[];
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function POST(req: Request) {
  const key = req.headers.get("x-device-key") ?? "";
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  if (!body.serial || !Array.isArray(body.punches)) {
    return Response.json({ error: "serial and punches[] are required" }, { status: 400 });
  }
  if (body.punches.length > 5000) return Response.json({ error: "max 5000 punches per request" }, { status: 413 });

  const [device] = await sql<{ id: string; api_key_hash: string | null }[]>`
    select id, api_key_hash from devices where serial_no = ${body.serial}`;
  const ok =
    device?.api_key_hash &&
    key.length > 0 &&
    timingSafeEqual(Buffer.from(sha256(key)), Buffer.from(device.api_key_hash));
  if (!ok) return Response.json({ error: "unknown device or bad key" }, { status: 401 });

  const rows = [];
  const rejected: number[] = [];
  for (const [i, p] of body.punches.entries()) {
    const t = p.time ? new Date(p.time) : null;
    if (!p.userId || !t || isNaN(t.getTime())) {
      rejected.push(i);
      continue;
    }
    rows.push({ device_id: device.id, device_user_id: String(p.userId), punched_at: t, method: p.method ?? null });
  }

  let inserted = 0;
  if (rows.length) {
    const res = await sql`
      insert into punches ${sql(rows, "device_id", "device_user_id", "punched_at", "method")}
      on conflict (device_user_id, punched_at) do nothing
      returning id`;
    inserted = res.length;
    // Link punches to employees by their enrolment ID.
    await sql`
      update punches p set employee_id = e.id
      from employees e
      where p.employee_id is null and p.device_user_id = e.device_user_id and p.device_id = ${device.id}`;
  }
  await sql`update devices set last_seen_at = now() where id = ${device.id}`;
  return Response.json({ received: body.punches.length, inserted, duplicates: rows.length - inserted, rejected });
}
