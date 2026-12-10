"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { insertPunches } from "@/lib/punch-store";
import { ensurePunchStore } from "@/lib/punch-store-column";
import { isPrivateLanIp, pullFromDevice } from "@/lib/zk-lan";

export interface LanPullOutcome {
  ip: string;
  error?: string;
  received?: number;
  inserted?: number;
  duplicates?: number;
  unknownUserIds?: string[];
  from?: string | null;
  to?: string | null;
  deviceLogs?: number | null;
  deviceUsers?: number | null;
  device?: string | null;
  deviceId?: string;
  port?: string;
  commKey?: string;
}

import { LAN_IPS_COOKIE } from "@/lib/zk-lan";

/** Pull the whole attendance log from a ZKTeco device on this server's network and save new punches. */
export async function lanPullAction(_prev: LanPullOutcome | null, fd: FormData): Promise<LanPullOutcome> {
  const ip = String(fd.get("ip") ?? "").trim();
  const keep = { deviceId: String(fd.get("device_id") ?? ""), port: String(fd.get("port") ?? "4370"), commKey: String(fd.get("comm_key") ?? "") }; // refill the form after a pull
  const me = await currentAccount();
  if (!me) return { ...keep, ip, error: "Your session expired. Sign in again." };
  if (!isPrivateLanIp(ip)) return { ...keep, ip, error: "Enter the device's local network address, like 192.168.1.201 (shown on the device under Menu → Comm. → Ethernet)." };
  const portNum = Number(String(fd.get("port") ?? "").trim() || 4370);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return { ...keep, ip, error: "Port must be a number (usually 4370)." };
  const appPorts = new Set([80, 443, 3000, 3443, Number(process.env.PORT ?? 3000), Number(process.env.ADMS_HTTPS_PORT ?? 3443)]);
  if (appPorts.has(portNum)) {
    return {
      ...keep, ip, port: "4370",
      error: `Port ${portNum} is this app's port (the one the device sends punches to). The pull connects to the device's own port, which is 4370 on ZKTeco devices (Menu → Comm. → PC Connection). Press Pull punches now again with 4370.`,
    };
  }

  const keyText = String(fd.get("comm_key") ?? "").trim();
  if (keyText && !/^\d{1,9}$/.test(keyText)) return { ...keep, ip, error: "Comm Key must be digits only, the same number as on the device (or leave it empty)." };
  const commKey = keyText ? Number(keyText) : 0;

  const deviceId = String(fd.get("device_id") ?? "");
  let device: { id: string; serial_no: string } | null = null;
  if (deviceId) {
    if (!/^[0-9a-f-]{36}$/i.test(deviceId)) return { ...keep, ip, error: "Pick a device from the list." };
    [device] = await sql<{ id: string; serial_no: string }[]>`select id, serial_no from devices where id = ${deviceId}`;
    if (!device) return { ...keep, ip, error: "That device is no longer registered. Reload the page." };
  }

  let pulled;
  try {
    pulled = await pullFromDevice(ip, portNum, commKey);
  } catch (e) {
    return { ...keep, ip, error: e instanceof Error ? e.message : "Could not read the device." };
  }

  // Remember the last few addresses so the next pull is one click.
  const jar = await cookies();
  const prev = (jar.get(LAN_IPS_COOKIE)?.value ?? "").split(",").filter(isPrivateLanIp);
  jar.set(LAN_IPS_COOKIE, [ip, ...prev.filter((p) => p !== ip)].slice(0, 10).join(","), {
    httpOnly: true, sameSite: "lax", path: "/devices", maxAge: 60 * 60 * 24 * 365,
  });

  const base = { ...keep, ip, deviceLogs: pulled.deviceLogs, deviceUsers: pulled.deviceUsers, device: device?.serial_no ?? null };
  if (pulled.punches.length === 0) return { ...base, received: 0, inserted: 0, duplicates: 0, unknownUserIds: [] };

  if (device) {
    await ensurePunchStore(); // punches pulled for a registered device take its store
    await sql`update devices set last_seen_at = now() where id = ${device.id}`;
  }
  const s = await insertPunches(pulled.punches, {
    deviceId: device?.id ?? null,
    source: "import",
    method: "lan",
    note: `LAN pull from ${device ? device.serial_no + " " : ""}${ip} by ${me.username}`,
  });
  revalidatePath("/devices");
  revalidatePath("/import");
  return {
    ...base, received: s.received, inserted: s.inserted, duplicates: s.duplicates, unknownUserIds: s.unknownUserIds,
    from: s.from?.toISOString() ?? null, to: s.to?.toISOString() ?? null,
  };
}
