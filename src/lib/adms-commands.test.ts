import { describe, expect, it } from "vitest";
import { manilaStamp, parseCommandReplies, resendCommands } from "./adms-commands";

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
