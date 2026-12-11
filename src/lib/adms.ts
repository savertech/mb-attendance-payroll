// ZKTeco ADMS ("Cloud Server" / PUSH) protocol: devices call /iclock/cdata and /iclock/getrequest over HTTP.
import { sql } from "./db";

/** A device that called /iclock with a serial number that is not registered on the Devices page. */
export type AdmsAttempt = { sn: string; ip: string; path: string; at: Date; count: number };

const MAX_UNKNOWN = 50;
const g = globalThis as unknown as { __admsUnknown?: Map<string, AdmsAttempt> };
const unknown = (g.__admsUnknown ??= new Map<string, AdmsAttempt>());

/** Unregistered devices seen since the app started, newest first (kept in memory only). */
export function unknownAdmsAttempts(): AdmsAttempt[] {
  return [...unknown.values()].sort((a, b) => b.at.getTime() - a.at.getTime());
}

function clientIp(req: Request): string {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().replace(/^::ffff:/, "");
  return ip || "unknown address";
}

function noteUnknown(req: Request, sn: string | null) {
  const key = sn?.trim().slice(0, 40) || "(no serial sent)";
  const ip = clientIp(req);
  const path = new URL(req.url).pathname;
  const prev = unknown.get(key);
  if (!prev) {
    console.warn(`[adms] unregistered device ${key} from ${ip} called ${path}`);
    if (unknown.size >= MAX_UNKNOWN) {
      const oldest = unknownAdmsAttempts().at(-1);
      if (oldest) unknown.delete(oldest.sn);
    }
  }
  unknown.delete(key); // re-insert so the map keeps recent entries last
  unknown.set(key, { sn: key, ip, path, at: new Date(), count: (prev?.count ?? 0) + 1 });
}

/**
 * The registered ZKTeco device with this serial (and marks it seen), or null. Unknown callers are remembered for the Devices page.
 * prevSeen is when the device was seen before this call (null the first time).
 */
export async function admsDevice(sn: string | null, req?: Request) {
  let d: { id: string; prev_seen: Date | null } | undefined;
  if (sn) {
    [d] = await sql<{ id: string; prev_seen: Date | null }[]>`
      with old as (select id, last_seen_at from devices where serial_no = ${sn} and vendor = 'zkteco')
      update devices d set last_seen_at = now() from old where d.id = old.id
      returning d.id, old.last_seen_at as prev_seen`;
    if (d) unknown.delete(sn);
  }
  if (!d && req) noteUnknown(req, sn);
  return d ? { id: d.id, prevSeen: d.prev_seen } : null;
}

/** Options sent on the device's first connection. Stamp "None" asks the device to upload its whole log once. */
export function admsHandshake(sn: string): string {
  return [
    `GET OPTION FROM: ${sn}`,
    "ATTLOGStamp=None",
    "OPERLOGStamp=9999",
    "ATTPHOTOStamp=None",
    "ErrorDelay=30",
    "Delay=10",
    "TransTimes=00:00;14:05",
    "TransInterval=1",
    "TransFlag=TransData AttLog",
    "TimeZone=8",
    "Realtime=1",
    "Encrypt=None",
  ].join("\n");
}

export const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain" } });
