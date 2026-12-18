// ZKTeco ADMS ("Cloud Server" / PUSH) protocol: devices call /iclock/cdata and /iclock/getrequest over HTTP.
import { sql } from "./db";

/** A device that called /iclock with a serial number that is not registered on the Devices page. */
export type AdmsAttempt = { sn: string; ip: string; path: string; at: Date; count: number; since: Date };

const MAX_UNKNOWN = 50;
/** A device silent this long that calls again counts as a new connection attempt (devices retry every few seconds while on). */
export const RETRY_GAP_MS = 10 * 60_000;
const g = globalThis as unknown as { __admsUnknown?: Map<string, AdmsAttempt>; __admsDismissed?: Map<string, Date> };
const unknown = (g.__admsUnknown ??= new Map<string, AdmsAttempt>());
const dismissed = (g.__admsDismissed ??= new Map<string, Date>());

/** Start of the attempt streak this call belongs to: a new streak begins after RETRY_GAP_MS of silence. */
export function attemptSince(prev: { at: Date; since: Date } | undefined, now: Date): Date {
  return prev && now.getTime() - prev.at.getTime() < RETRY_GAP_MS ? prev.since : now;
}

/** After Dismiss, a device that tries to connect again this long after the dismiss shows up again. */
export const DISMISS_MS = 60_000;

/** Hidden unless the device tried to connect again DISMISS_MS or more after it was dismissed. */
export function isDismissed(a: { at: Date }, dismissedAt: Date | undefined): boolean {
  return !!dismissedAt && a.at.getTime() - dismissedAt.getTime() < DISMISS_MS;
}

/** Unregistered devices seen since the app started and not dismissed, newest first (kept in memory only). */
export function unknownAdmsAttempts(): AdmsAttempt[] {
  return [...unknown.values()]
    .filter((a) => !isDismissed(a, dismissed.get(a.sn)))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** Hide an unregistered device from the Devices page; it shows again if it tries to connect 1 minute or more later. */
export function dismissAdmsAttempt(sn: string) {
  if (unknown.has(sn)) dismissed.set(sn, new Date());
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
      const oldest = [...unknown.values()].sort((a, b) => a.at.getTime() - b.at.getTime())[0];
      if (oldest) { unknown.delete(oldest.sn); dismissed.delete(oldest.sn); }
    }
  }
  const now = new Date();
  const since = attemptSince(prev, now);
  const count = since === now ? 1 : (prev?.count ?? 0) + 1; // count tries in this attempt only
  unknown.delete(key); // re-insert so the map keeps recent entries last
  unknown.set(key, { sn: key, ip, path, at: now, count, since });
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
    if (d) { unknown.delete(sn); dismissed.delete(sn); }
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
