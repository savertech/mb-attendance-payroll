import { describe, expect, it } from "vitest";
import { parseAttLog, parseByName, parseCsv, parseLocalDateTime, parseTable, cellToString } from "./zk-import";

const iso = (d: Date | null) => d?.toISOString();

describe("parseLocalDateTime", () => {
  it("reads Manila local time in common formats", () => {
    expect(iso(parseLocalDateTime("2026-11-30 08:05:09"))).toBe("2026-11-30T00:05:09.000Z");
    expect(iso(parseLocalDateTime("2026/11/30 8:05"))).toBe("2026-11-30T00:05:00.000Z");
    expect(iso(parseLocalDateTime("11/30/2026 5:30 PM"))).toBe("2026-11-30T09:30:00.000Z");
    expect(iso(parseLocalDateTime("30-11-2026 12:10 AM"))).toBe("2026-11-29T16:10:00.000Z");
    expect(iso(parseLocalDateTime("2026-11-30", "17:01:00"))).toBe("2026-11-30T09:01:00.000Z");
  });
  it("rejects junk and impossible dates", () => {
    expect(parseLocalDateTime("hello")).toBeNull();
    expect(parseLocalDateTime("2026-02-31 08:00")).toBeNull();
    expect(parseLocalDateTime("2026-11-30 25:00")).toBeNull();
  });
});

describe("attlog.dat", () => {
  it("parses tab and space separated lines, skips bad ones", () => {
    const text = "    1001\t2026-11-30 07:58:12\t1\t0\t0\t0\r\n1002 2026-11-30 08:20:00 0 1 0 0\n\ngarbage line\n";
    const r = parseAttLog(text);
    expect(r.punches.map((p) => p.userId)).toEqual(["1001", "1002"]);
    expect(iso(r.punches[0].time)).toBe("2026-11-29T23:58:12.000Z");
    expect(r.skipped).toEqual([{ line: 4, text: "garbage line" }]);
  });
});

describe("tables", () => {
  it("ZKTeco device export with Date/Time column", () => {
    const rows = parseCsv('Department,Name,No.,Date/Time,Location ID,ID Number,VerifyCode,CardNo\r\nOFFICE,Ana,1001,11/30/2026 7:58 AM,1,,FP,\r\nOFFICE,Ana,1001,11/30/2026 5:02 PM,1,,FP,\r\n');
    const r = parseTable(rows);
    expect(r.punches).toHaveLength(2);
    expect(r.punches[1].userId).toBe("1001");
    expect(iso(r.punches[1].time)).toBe("2026-11-30T09:02:00.000Z");
  });
  it("separate Date and Time columns with a title row above the header", () => {
    const rows = [["Attendance Report"], ["AC-No.", "Name", "Date", "Time"], ["7", "Jose", "2026-11-30", "08:01"], ["", "", "", ""]];
    const r = parseTable(rows);
    expect(r.punches).toEqual([{ userId: "7", time: new Date("2026-11-30T08:01:00+08:00") }]);
  });
  it("Excel date cell with midnight time and time cell with 1899 date", () => {
    const r = parseTable([["AC-No.", "Date", "Time"], ["1007", "2026-11-29 00:00:00", "1899-12-30 07:55:00"], ["1007", "2026-11-29", "4:10 PM"]]);
    expect(r.punches.map((p) => p.time.toISOString())).toEqual(["2026-11-28T23:55:00.000Z", "2026-11-29T08:10:00.000Z"]);
  });
  it("Excel numeric ids and Date cells", () => {
    expect(cellToString(new Date(Date.UTC(2026, 10, 30, 8, 1, 0)))).toBe("2026-11-30 08:01:00");
    const r = parseTable([["User ID", "Check Time"], ["1001.0", "2026-11-30 08:01:00"]]);
    expect(r.punches[0].userId).toBe("1001");
  });
  it("CSV with quotes and semicolons", () => {
    expect(parseCsv('a;"b;c";"d ""e"""\n1;2;3')).toEqual([["a", "b;c", 'd "e"'], ["1", "2", "3"]]);
  });
  it("parseByName picks the right parser", () => {
    expect(parseByName("ABC_attlog.dat", "1\t2026-11-30 08:00:00\t0\t1").punches).toHaveLength(1);
    expect(parseByName("export.csv", "No.,Time\n5,2026-11-30 08:00").punches).toHaveLength(1);
  });
});

describe("parseAttLog key=value lines (newer ADMS firmware)", () => {
  it("reads PIN/DateTime and pin/time fields and an ATTLOG prefix", () => {
    const r = parseAttLog("ATTLOG PIN=1006\tDateTime=2026-12-10 07:58:03\tVerified=15\tStatus=0\npin=1007\ttime=2026-12-10 08:02:00\n");
    expect(r.skipped).toEqual([]);
    expect(r.punches.map((p) => [p.userId, p.time.toISOString()])).toEqual([
      ["1006", "2026-12-09T23:58:03.000Z"],
      ["1007", "2026-12-10T00:02:00.000Z"],
    ]);
  });
});
