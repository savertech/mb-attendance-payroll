import { describe, expect, it } from "vitest";
import { deviceTimeToManila, isPrivateLanIp, parseIpList, recordsToPunches } from "./zk-lan";

describe("isPrivateLanIp", () => {
  it("accepts private network addresses only", () => {
    for (const ip of ["192.168.1.201", "10.0.0.5", "172.16.3.4", "172.31.255.254"]) expect(isPrivateLanIp(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "127.0.0.1", "192.168.1.256", "192.168.1.0", "192.168.1.255", "example.com", "", "192.168.1"])
      expect(isPrivateLanIp(ip)).toBe(false);
  });
});

describe("parseIpList", () => {
  it("splits on commas, spaces and new lines and drops repeats", () => {
    expect(parseIpList(" 192.168.1.201, 192.168.1.202\n192.168.1.201 ")).toEqual(["192.168.1.201", "192.168.1.202"]);
  });
});

describe("device times", () => {
  it("reads the device clock as Manila time whatever the server zone", () => {
    const local = new Date(2026, 11, 10, 8, 5, 9); // as node-zklib builds it
    expect(deviceTimeToManila(local).toISOString()).toBe("2026-12-10T00:05:09.000Z");
  });
  it("turns records into punches and skips bad ones", () => {
    const p = recordsToPunches([
      { deviceUserId: "1006\u0000\u0000", recordTime: new Date(2026, 11, 10, 17, 0, 0) },
      { deviceUserId: "", recordTime: new Date() },
      { deviceUserId: "7", recordTime: "not a date" },
    ]);
    expect(p).toEqual([{ userId: "1006", time: new Date("2026-12-10T09:00:00.000Z") }]);
  });
});
