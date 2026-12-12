import { describe, expect, it } from "vitest";
import { isPrivateLanIp, parseIpList } from "./zk-lan";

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

