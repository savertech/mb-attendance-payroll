import { describe, expect, it } from "vitest";
import { autoCatchUpRange, manilaStamp, parseCommandReplies, resendCommands } from "./adms-commands";

describe("ADMS commands", () => {
  it("formats times in Manila time", () => {
    expect(manilaStamp(new Date("2026-12-10T16:30:05Z"))).toBe("2026-12-11 00:30:05");
  });
  it("builds the re-send commands", () => {
    const [q, check] = resendCommands(new Date("2026-11-30T16:00:00Z"), new Date("2026-12-11T15:59:59Z"));
    expect(q).toBe("DATA QUERY ATTLOG StartTime=2026-12-01 00:00:00\tEndTime=2026-12-11 23:59:59");
    expect(check).toBe("CHECK");
  });
  it("reads device command replies", () => {
    expect(parseCommandReplies("ID=12&Return=0&CMD=DATA\nID=13&Return=-1002&CMD=CHECK\n")).toEqual([
      { id: 12, ret: "0" },
      { id: 13, ret: "-1002" },
    ]);
  });
});

describe("automatic catch-up", () => {
  const now = new Date("2026-12-11T04:00:00Z");
  const h = 3600_000;
  it("asks for everything since a device went quiet", () => {
    const r = autoCatchUpRange(now, new Date(now.getTime() - 5 * h), new Date(now.getTime() - 1 * h));
    expect(r?.from.toISOString()).toBe("2026-12-10T22:00:00.000Z");
    expect(r?.to.toISOString()).toBe("2026-12-11T05:00:00.000Z");
  });
  it("asks for the last few days every few hours", () => {
    expect(autoCatchUpRange(now, new Date(now.getTime() - 10_000), new Date(now.getTime() - 2 * h))).toBeNull();
    const r = autoCatchUpRange(now, new Date(now.getTime() - 10_000), new Date(now.getTime() - 7 * h));
    expect(r?.from.toISOString()).toBe("2026-12-08T04:00:00.000Z");
    expect(autoCatchUpRange(now, new Date(now.getTime() - 10_000), null)).not.toBeNull();
  });
  it("never reaches back more than a month", () => {
    const r = autoCatchUpRange(now, new Date("2026-01-01T00:00:00Z"), null);
    expect(r?.from.toISOString()).toBe("2026-11-10T04:00:00.000Z");
  });
});
