// ADMS server commands (sent to a device on its next /iclock/getrequest poll) and a short log of what devices send.
// Same tables as supabase/migrations/0023_device_commands.sql; the app also creates them by itself.
import { sql } from "./db";
import { admsDevice, text } from "./adms";
import { insertPunches } from "./punch-store";
import { parseAttLog } from "./zk-import";

const SETUP = `
set client_min_messages to warning;
create table if not exists device_commands (
  id serial primary key,
  device_id uuid not null references devices(id) on delete cascade,
  command text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  done_at timestamptz,
  return_code text
);
alter table device_commands add column if not exists auto boolean not null default false;
create index if not exists device_commands_pending on device_commands (device_id) where sent_at is null;
create table if not exists device_traffic (
  id bigserial primary key,
  at timestamptz not null default now(),
  serial_no text,
  method text not null,
  path text not null,
  body text,
  reply text
);
create index if not exists device_traffic_at on device_traffic (at desc);
`;

const g = globalThis as unknown as { __admsCmdSetup?: Promise<unknown> };
export function ensureDeviceCommands(): Promise<unknown> {
  g.__admsCmdSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__admsCmdSetup = undefined;
    throw e;
  });
  return g.__admsCmdSetup;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "YYYY-MM-DD HH:MM:SS" in Manila time, the way the device's clock reads. */
export function manilaStamp(d: Date): string {
  const m = new Date(d.getTime() + 8 * 3600_000);
  return `${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())} ${pad(m.getUTCHours())}:${pad(m.getUTCMinutes())}:${pad(m.getUTCSeconds())}`;
}

/** Commands that ask a device to upload its stored punches between two times again. */
export function resendCommands(from: Date, to: Date): string[] {
  return [
    // PUSH protocol: upload attendance records in a time range (newer firmware).
    `DATA QUERY ATTLOG StartTime=${manilaStamp(from)}\tEndTime=${manilaStamp(to)}`,
    // Older firmware: re-read the server options (ATTLOGStamp=None) and upload what it holds.
    "CHECK",
  ];
}

export async function queueCommands(deviceId: string, commands: string[], auto = false) {
  await ensureDeviceCommands();
  for (const c of commands) await sql`insert into device_commands (device_id, command, auto) values (${deviceId}, ${c}, ${auto})`;
}

/** A device that was silent this long was offline (no internet or no power), so it is asked for what it took meanwhile. */
export const OFFLINE_GAP_MS = 10 * 60_000;
/** Besides that, every device is asked for its last few days this often, in case an outage went unnoticed. */
export const AUTO_EVERY_MS = 6 * 3600_000;
export const AUTO_DAYS = 3;

/**
 * Decide whether to ask the device to re-send punches by itself. Returns the time range to ask for, or null.
 * lastAuto: when the last automatic request was queued (null if never).
 */
export function autoCatchUpRange(now: Date, prevSeen: Date | null, lastAuto: Date | null): { from: Date; to: Date } | null {
  const to = new Date(now.getTime() + 3600_000); // a little ahead, in case the device clock runs fast
  if (prevSeen && now.getTime() - prevSeen.getTime() > OFFLINE_GAP_MS) {
    const from = new Date(Math.max(prevSeen.getTime() - 3600_000, now.getTime() - 31 * 86400_000));
    return { from, to };
  }
  if (!lastAuto || now.getTime() - lastAuto.getTime() > AUTO_EVERY_MS) {
    return { from: new Date(now.getTime() - AUTO_DAYS * 86400_000), to };
  }
  return null;
}

/** Called on each device poll: queues an automatic "re-send punches" when the device was offline or it is time again. */
export async function autoCatchUp(deviceId: string, prevSeen: Date | null, now = new Date()) {
  await ensureDeviceCommands();
  const [last] = await sql<{ created_at: Date; sent_at: Date | null }[]>`
    select created_at, sent_at from device_commands where device_id = ${deviceId} and auto order by id desc limit 1`;
  if (last && !last.sent_at) return; // one is already waiting
  const range = autoCatchUpRange(now, prevSeen, last?.created_at ?? null);
  if (range) await queueCommands(deviceId, [resendCommands(range.from, range.to)[0]], true);
}

/** Pending commands for the device, formatted "C:<id>:<command>", and marked as sent. */
export async function takeCommands(deviceId: string): Promise<string[]> {
  await ensureDeviceCommands();
  const rows = await sql<{ id: number; command: string }[]>`
    update device_commands set sent_at = now()
    where id in (select id from device_commands where device_id = ${deviceId} and sent_at is null order by id limit 5)
    returning id, command`;
  return rows.sort((a, b) => a.id - b.id).map((r) => `C:${r.id}:${r.command}`);
}

/** Device replies to /iclock/devicecmd look like "ID=12&Return=0&CMD=DATA" (one per line). */
export function parseCommandReplies(body: string): { id: number; ret: string }[] {
  const out: { id: number; ret: string }[] = [];
  for (const line of body.split(/\r?\n/)) {
    const p = new URLSearchParams(line.trim());
    const id = Number(p.get("ID"));
    if (Number.isInteger(id) && id > 0) out.push({ id, ret: p.get("Return") ?? "" });
  }
  return out;
}

export async function markCommandsDone(deviceId: string, body: string) {
  await ensureDeviceCommands();
  for (const r of parseCommandReplies(body)) {
    await sql`update device_commands set done_at = now(), return_code = ${r.ret} where id = ${r.id} and device_id = ${deviceId}`;
  }
}

export type CommandRow = { id: number; command: string; auto: boolean; created_at: Date; sent_at: Date | null; done_at: Date | null; return_code: string | null };
export async function recentCommands(deviceId: string, limit = 6): Promise<CommandRow[]> {
  await ensureDeviceCommands();
  return sql<CommandRow[]>`
    select id, command, auto, created_at, sent_at, done_at, return_code from device_commands
    where device_id = ${deviceId} order by id desc limit ${limit}`;
}

/** Keep a short record of device messages (not the routine polls), so missing punches can be traced. */
export async function logTraffic(req: Request, body: string, reply: string) {
  try {
    await ensureDeviceCommands();
    const u = new URL(req.url);
    await sql`
      insert into device_traffic (serial_no, method, path, body, reply)
      values (${u.searchParams.get("SN")}, ${req.method}, ${(u.pathname + u.search).slice(0, 300)}, ${body.slice(0, 600)}, ${reply.slice(0, 300)})`;
    if (Math.random() < 0.02) await sql`delete from device_traffic where at < now() - interval '14 days'`;
  } catch (e) {
    console.warn("[adms] could not log traffic", e);
  }
}

export type TrafficRow = { at: Date; serial_no: string | null; method: string; path: string; body: string | null; reply: string | null };
export async function recentTraffic(limit = 40): Promise<TrafficRow[]> {
  await ensureDeviceCommands();
  return sql<TrafficRow[]>`select at, serial_no, method, path, body, reply from device_traffic order by id desc limit ${limit}`;
}

/** Attendance upload: ATTLOG lines in the body. Other tables (OPERLOG, ATTPHOTO, ...) are accepted and ignored. */
export async function receiveAttendance(req: Request, table: string | null) {
  const sn = new URL(req.url).searchParams.get("SN");
  const device = await admsDevice(sn, req);
  const body = await req.text();
  if (!device) {
    await logTraffic(req, body, "UNKNOWN DEVICE");
    return text("UNKNOWN DEVICE", 403);
  }
  let reply = "OK";
  if ((table ?? "").toUpperCase() === "ATTLOG") {
    const { punches, skipped } = parseAttLog(body);
    if (punches.length) await insertPunches(punches, { deviceId: device.id, source: "device", method: "zkteco" });
    if (skipped.length) console.warn(`[adms] ${sn}: ${skipped.length} ATTLOG line(s) not understood, e.g. ${JSON.stringify(skipped[0].text)}`);
    reply = `OK: ${punches.length}`;
  }
  await logTraffic(req, body, reply);
  return text(reply);
}

