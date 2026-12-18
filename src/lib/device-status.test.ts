import { describe, expect, it } from "vitest";
import { storeDeviceStatus } from "./device-status";

const now = new Date("2026-12-11T12:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);

describe("storeDeviceStatus", () => {
  it("is online when seen within 10 minutes", () => {
    const m = storeDeviceStatus([{ store_id: "a", serial_no: "S1", last_seen_at: ago(9) }], now);
    expect(m.get("a")).toEqual({ online: true, total: 1, offline: [] });
  });
  it("is offline after more than 10 minutes or when never seen", () => {
    const m = storeDeviceStatus([
      { store_id: "a", serial_no: "S1", last_seen_at: ago(11) },
      { store_id: "b", serial_no: "S2", last_seen_at: null },
    ], now);
    expect(m.get("a")?.online).toBe(false);
    expect(m.get("b")?.offline).toEqual([{ serial: "S2", lastSeen: null }]);
  });
  it("a store with one offline device of two is offline; stores without devices are absent", () => {
    const m = storeDeviceStatus([
      { store_id: "a", serial_no: "S1", last_seen_at: ago(1) },
      { store_id: "a", serial_no: "S2", last_seen_at: ago(30) },
    ], now);
    expect(m.get("a")).toMatchObject({ online: false, total: 2, offline: [{ serial: "S2" }] });
    expect(m.has("c")).toBe(false);
  });
});
