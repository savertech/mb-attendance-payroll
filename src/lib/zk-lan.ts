// Pull the attendance log straight from a ZKTeco device on the same network (port 4370), for devices
// without the Cloud Server (ADMS) setting. Like scripts/zk-pull.mjs, but run by the app server, and with Comm Key support.
import { ZkError, ZkTcp } from "./zk-tcp";
import type { ParsedPunch } from "./zk-import";

/** Cookie on /devices with the last device IPs pulled from. */
export const LAN_IPS_COOKIE = "zk_lan_ips";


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

export interface LanPull {
  punches: ParsedPunch[];
  deviceLogs: number | null;
  deviceUsers: number | null;
}

/** Connect to one device and read its whole attendance log. Throws an Error with a plain message on failure. */
export async function pullFromDevice(ip: string, port = 4370, commKey = 0): Promise<LanPull> {
  if (!isPrivateLanIp(ip)) throw new Error("Enter the device's local network address, like 192.168.1.201.");
  const zk = new ZkTcp(ip, port, 15000);
  try {
    try {
      await zk.connect(commKey);
    } catch (e) {
      const err = e instanceof ZkError ? e : new ZkError(e instanceof Error ? e.message : "no answer", "unreachable");
      if (err.kind === "auth") throw new Error("The device rejected the Comm Key. Enter the same number as on the device (Menu → Comm. → PC Connection → Comm Key).");
      if (err.kind === "refused") {
        throw new Error(
          `The device answered but refused the connection (${err.message}). Check the Comm Key. Some newer firmware does not allow reading the log over the network at all, ` +
            "or only with the HTTPS switch under Menu → Comm. → PC Connection turned off. For such a device use the Cloud Server setting or the USB download.",
        );
      }
      throw new Error(
        `Could not reach the device (${err.message}). Check the IP on the device (Menu → Comm. → Ethernet) and that this server PC is on the same network.` +
          (port === 4370 ? "" : ` Port ${port} is unusual: ZKTeco devices use 4370 (Menu → Comm. → PC Connection).`),
      );
    }
    const info = await zk.sizes().catch(() => null);
    let punches;
    try {
      punches = await zk.attendance(info?.logs ?? null);
    } catch (e) {
      throw new Error(`Connected, but could not read the attendance log (${e instanceof Error ? e.message : "no answer"}). Try again in a minute.`);
    }
    return { punches, deviceLogs: info?.logs ?? null, deviceUsers: info?.users ?? null };
  } finally {
    await zk.disconnect().catch(() => {});
  }
}
