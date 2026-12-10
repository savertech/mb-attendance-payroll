// Pull the attendance log straight from a ZKTeco device on the same network (port 4370), for devices
// without the Cloud Server (ADMS) setting. Same as scripts/zk-pull.mjs, but run by the app server.
import { createRequire } from "node:module";
import type { ParsedPunch } from "./zk-import";

/** Cookie on /devices with the last device IPs pulled from. */
export const LAN_IPS_COOKIE = "zk_lan_ips";

const MANILA_OFFSET_MS = 8 * 3600_000;

/** Only private network addresses: the server should never be used to probe the internet. */
export function isPrivateLanIp(ip: string): boolean {
  const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  if (d === 0 || d === 255) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Split "192.168.1.201, 192.168.1.202" (commas, spaces or new lines) into unique addresses. */
export function parseIpList(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

/**
 * node-zklib builds each record time with `new Date(y, m, d, h, mi, s)` in the server's time zone.
 * The device clock is Philippine time, so read those parts back and treat them as Manila time,
 * which gives the right instant whatever time zone the server runs in.
 */
export function deviceTimeToManila(local: Date): Date {
  return new Date(
    Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes(), local.getSeconds()) -
      MANILA_OFFSET_MS,
  );
}

export function recordsToPunches(records: { deviceUserId: unknown; recordTime: unknown }[]): ParsedPunch[] {
  const out: ParsedPunch[] = [];
  for (const r of records) {
    const userId = String(r.deviceUserId ?? "").replace(/\0/g, "").trim();
    const t = r.recordTime instanceof Date ? r.recordTime : new Date(String(r.recordTime));
    if (!userId || Number.isNaN(t.getTime())) continue;
    out.push({ userId, time: deviceTimeToManila(t) });
  }
  return out;
}

function errText(e: unknown): string {
  const any = e as { err?: { message?: string; code?: string }; message?: string; code?: string } | null;
  return any?.err?.code ?? any?.err?.message ?? any?.code ?? any?.message ?? "no answer";
}

interface ZkClient {
  createSocket(): Promise<unknown>;
  getInfo(): Promise<{ userCounts?: number; logCounts?: number }>;
  getAttendances(): Promise<{ data: { deviceUserId: unknown; recordTime: unknown }[] }>;
  disconnect(): Promise<unknown>;
}

export interface LanPull {
  punches: ParsedPunch[];
  deviceLogs: number | null;
  deviceUsers: number | null;
}

/** Connect to one device and read its whole attendance log. Throws an Error with a plain message on failure. */
export async function pullFromDevice(ip: string, port = 4370): Promise<LanPull> {
  if (!isPrivateLanIp(ip)) throw new Error("Enter the device's local network address, like 192.168.1.201.");
  const require = createRequire(import.meta.url);
  const ZKLib = require("node-zklib") as new (ip: string, port: number, timeout: number, inport: number) => ZkClient;
  const zk = new ZKLib(ip, port, 20000, 5200);
  try {
    try {
      await zk.createSocket();
    } catch (e) {
      throw new Error(
        `Could not reach the device (${errText(e)}). Check the IP on the device (Menu → Comm. → Ethernet) and that this server PC is on the same network.` +
          (port === 4370
            ? " On the device, Menu → Comm. → PC Connection should show port 4370 and Comm Key 0 (a Comm Key password blocks the pull)."
            : ` Port ${port} is unusual: ZKTeco devices use 4370 (Menu → Comm. → PC Connection).`),
      );
    }
    const info = await zk.getInfo().catch(() => null);
    let data;
    try {
      ({ data } = await zk.getAttendances());
    } catch (e) {
      throw new Error(`Connected, but could not read the attendance log (${errText(e)}). Try again in a minute.`);
    }
    return { punches: recordsToPunches(data ?? []), deviceLogs: info?.logCounts ?? null, deviceUsers: info?.userCounts ?? null };
  } finally {
    await zk.disconnect().catch(() => {});
  }
}
