import { describe, expect, it } from "vitest";
import { shift12, time12 } from "./format";

describe("12-hour shift times", () => {
  it("converts clock times", () => {
    expect(time12("00:30")).toBe("12:30 AM");
    expect(time12("08:00")).toBe("8:00 AM");
    expect(time12("12:00")).toBe("12:00 PM");
    expect(time12("18:00:00")).toBe("6:00 PM");
  });
  it("converts shift labels and leaves other labels alone", () => {
    expect(shift12("15:00–01:00")).toBe("3:00 PM–1:00 AM");
    expect(shift12("Day off")).toBe("Day off");
    expect(shift12("No shift")).toBe("No shift");
  });
});
