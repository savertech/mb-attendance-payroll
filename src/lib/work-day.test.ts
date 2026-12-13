import { describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ sql: () => { throw new Error("no db in tests"); } }));
import { manilaTime, type Shift } from "./attendance";
import { workDateOf, type ShiftOn } from "./work-day";
import { onDutyByDay, type PunchRow } from "./on-duty-report";

const night: Shift = { start: "19:00", end: "05:00", breakMinutes: 60 };
const day: Shift = { start: "08:00", end: "17:00", breakMinutes: 60 };
const every = (s: Shift | null): ShiftOn => () => s;

describe("workDateOf", () => {
  it("puts an overnight shift's after-midnight time out on the date the shift starts", () => {
    expect(workDateOf(manilaTime("2026-12-01", "19:02"), every(night))).toBe("2026-12-01");
    expect(workDateOf(manilaTime("2026-12-02", "05:10"), every(night))).toBe("2026-12-01");
    expect(workDateOf(manilaTime("2026-12-02", "18:45"), every(night))).toBe("2026-12-02");
  });
  it("matches the screenshot: 6:07 PM Dec 11, 4:26 AM Dec 12, 6:15 PM Dec 12, 4:11 AM Dec 13 on an 6 PM–4 AM shift", () => {
    const sh = every({ start: "18:00", end: "04:00", breakMinutes: 60 });
    const at = (d: string, t: string) => workDateOf(manilaTime(d, t), sh);
    expect([at("2026-12-11", "18:07"), at("2026-12-12", "04:26"), at("2026-12-12", "15:00"), at("2026-12-12", "18:15"), at("2026-12-13", "04:11")])
      .toEqual(["2026-12-11", "2026-12-11", "2026-12-12", "2026-12-12", "2026-12-12"]);
  });
  it("day shifts: late overtime past midnight stays with the shift, like payroll; otherwise the calendar date", () => {
    expect(workDateOf(manilaTime("2026-12-02", "00:30"), every(day))).toBe("2026-12-01");
    expect(workDateOf(manilaTime("2026-12-02", "03:00"), every(day))).toBe("2026-12-02");
    expect(workDateOf(manilaTime("2026-12-02", "07:55"), every(day))).toBe("2026-12-02");
    expect(workDateOf(manilaTime("2026-12-02", "04:30"), every(null))).toBe("2026-12-02");
  });
  it("switching from a night shift to a day shift: an early punch goes to the shift it is closest to", () => {
    const sh: ShiftOn = (d) => (d === "2026-12-01" ? night : day);
    expect(workDateOf(manilaTime("2026-12-02", "05:20"), sh)).toBe("2026-12-01");
    expect(workDateOf(manilaTime("2026-12-02", "07:30"), sh)).toBe("2026-12-02");
  });
  it("a shift starting at midnight takes a punch just before it", () => {
    expect(workDateOf(manilaTime("2026-12-01", "23:50"), every({ start: "00:00", end: "08:00", breakMinutes: 60 }))).toBe("2026-12-02");
  });
});

describe("onDutyByDay with work days", () => {
  const p = (date: string, hm: string): PunchRow => ({ employeeId: "1", name: "N1", employeeNo: "E1", store: "A", punchedAt: manilaTime(date, hm) });
  it("counts an overnight shift once, on the date it starts, still in after midnight", () => {
    const wd = (r: PunchRow) => workDateOf(r.punchedAt, every(night));
    const [d] = onDutyByDay([p("2026-12-01", "19:00")], manilaTime("2026-12-02", "02:00"), wd);
    expect(d.date).toBe("2026-12-01");
    expect(d.entries[0].stillIn).toBe(true);
    const days = onDutyByDay([p("2026-12-01", "19:00"), p("2026-12-02", "05:00")], manilaTime("2026-12-02", "10:00"), wd);
    expect(days.map((x) => x.date)).toEqual(["2026-12-01"]);
    expect(days[0].entries[0]).toMatchObject({ workedMinutes: 600, stillIn: false });
  });
});
