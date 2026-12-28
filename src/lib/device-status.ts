// Online / offline light for each store's network devices on the dashboard.
import { OFFLINE_GAP_MS } from "./adms-commands";

export type StoreDevice = { store_id: string; serial_no: string; last_seen_at: Date | null };
export type StoreDeviceStatus = { online: boolean; total: number; offline: { serial: string; lastSeen: Date | null }[] };

/**
 * Group devices by store. A device is offline when it has not checked in for more than
 * OFFLINE_GAP_MS (10 minutes), the same rule the automatic punch catch-up uses. A store is
 * online only when every one of its devices is.
 */
export function storeDeviceStatus(devices: StoreDevice[], now: Date): Map<string, StoreDeviceStatus> {
  const out = new Map<string, StoreDeviceStatus>();
  for (const d of devices) {
    const s = out.get(d.store_id) ?? { online: true, total: 0, offline: [] };
    s.total++;
    const seen = d.last_seen_at ? new Date(d.last_seen_at) : null;
    if (!seen || now.getTime() - seen.getTime() > OFFLINE_GAP_MS) {
      s.online = false;
      s.offline.push({ serial: d.serial_no, lastSeen: seen });
    }
    out.set(d.store_id, s);
  }
  return out;
}
