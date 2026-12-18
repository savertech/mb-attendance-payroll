import { describe, expect, it } from "vitest";
import { onDutyByDay, type PunchRow } from "./on-duty-report";
import { manilaTime } from "./attendance";

const p = (id: string, store: string, date: string, hm: string): PunchRow => ({ employeeId: id, name: `N${id}`, employeeNo: `E${id}`, store, punchedAt: manilaTime(date, hm) });

describe("onDutyByDay", () => {
  it("groups by Manila date, newest first, sorted by store then name", () => {
    const days = onDutyByDay([
      p("2", "B", "2026-12-01", "07:00"), p("2", "B", "2026-12-01", "16:00"),
      p("1", "A", "2026-12-01", "08:00"),
      p("1", "A", "2026-12-02", "00:30"), // just after midnight Manila = Dec 2
    ], manilaTime("2026-12-02", "10:00"));
    expect(days.map((d) => d.date)).toEqual(["2026-12-02", "2026-12-01"]);
    const d1 = days[1].entries;
    expect(d1.map((e) => e.employeeId)).toEqual(["1", "2"]);
    expect(d1[1]).toMatchObject({ workedMinutes: 540, punches: 2, stillIn: false });
    expect(d1[0]).toMatchObject({ timeOut: null, stillIn: false }); // not today, so not "still in"
    expect(days[0].entries[0].stillIn).toBe(true);
  });
  it("sums in/out pairs around a break", () => {
    const [d] = onDutyByDay([p("1", "A", "2026-12-01", "07:00"), p("1", "A", "2026-12-01", "12:00"), p("1", "A", "2026-12-01", "13:00"), p("1", "A", "2026-12-01", "16:00")]);
    expect(d.entries[0].workedMinutes).toBe(480);
  });
});
