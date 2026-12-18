import { describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ sql: () => { throw new Error("no db in tests"); } }));
import { computeDay, manilaTime, type Shift } from "./attendance";
import { applyFix, daysFrom } from "./punch-corrections";
import { punchesOfWorkDay, type ShiftOn } from "./work-day";

// Anne Apalla, Dec 16-17 2026: AM shift 8 AM-6 PM every day, straight duty 1:12 PM Dec 16 to 4:01 AM Dec 17.
const am: Shift = { start: "08:00", end: "18:00", breakMinutes: 60 };
const every: ShiftOn = () => am;
const tin = manilaTime("2026-12-16", "13:12");
const tout = manilaTime("2026-12-17", "04:01");

describe("punch corrections", () => {
  it("without a fix, the 4:01 AM time out is read as Dec 17's time in", () => {
    expect(punchesOfWorkDay("2026-12-16", [tin, tout], every)).toEqual([tin]);
    expect(punchesOfWorkDay("2026-12-17", [tin, tout], every)).toEqual([tout]);
  });

  it("moved to Dec 16, it becomes that day's time out and payroll counts it", () => {
    const days = daysFrom([{ punched_at: tout, work_date: "2026-12-16" }]);
    const d16 = punchesOfWorkDay("2026-12-16", [tin, tout], every, undefined, days);
    expect(d16).toEqual([tin, tout]);
    expect(punchesOfWorkDay("2026-12-17", [tin, tout], every, undefined, days)).toEqual([]);
    // 4:01 AM is 10 hours after the 6 PM shift end, outside the usual window, but the move keeps it.
    const r = computeDay("2026-12-16", am, d16, undefined, 0, undefined, new Set([tout.getTime()]));
    expect(r.status).toBe("present");
    expect(r.timeIn).toEqual(tin);
    expect(r.timeOut).toEqual(tout);
    // Without the move set, computeDay would drop it as before.
    expect(computeDay("2026-12-16", am, d16).status).toBe("incomplete");
  });

  it("a repeat tap behind the moved punch moves with it", () => {
    const repeat = new Date(tout.getTime() + 20_000);
    const days = daysFrom([{ punched_at: tout, work_date: "2026-12-16" }]);
    expect(punchesOfWorkDay("2026-12-16", [tin, tout, repeat], every, undefined, days)).toEqual([tin, tout, repeat]);
    expect(punchesOfWorkDay("2026-12-17", [tin, tout, repeat], every, undefined, days)).toEqual([]);
  });

  it("applyFix: marks, moves within a day of the punch's own date, and back to automatic", () => {
    const now = { direction: null, workDate: null } as const;
    expect(applyFix("out", now, "2026-12-17", "2026-12-17")).toEqual({ direction: "out", workDate: null });
    expect(applyFix("prev", now, "2026-12-17", "2026-12-17")).toEqual({ direction: null, workDate: "2026-12-16" });
    expect(applyFix("prev", { direction: null, workDate: "2026-12-16" }, "2026-12-16", "2026-12-17")).toBeNull();
    expect(applyFix("next", { direction: null, workDate: "2026-12-16" }, "2026-12-16", "2026-12-17")).toEqual({ direction: null, workDate: "2026-12-17" });
    expect(applyFix("reset", { direction: "out", workDate: "2026-12-16" }, "2026-12-16", "2026-12-17")).toEqual({ direction: "out", workDate: null });
    expect(applyFix("delete", { direction: "out", workDate: "2026-12-16" }, "2026-12-16", "2026-12-17")).toEqual({ direction: "out", workDate: "2026-12-16" });
    expect(applyFix("unmark", { direction: "in", workDate: null }, "2026-12-17", "2026-12-17")).toEqual({ direction: null, workDate: null });
  });
});
