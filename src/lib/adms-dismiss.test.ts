import { describe, expect, it, vi } from "vitest";
vi.mock("./db", () => ({ sql: () => [] }));
import { attemptSince, DISMISS_MS, isDismissed, RETRY_GAP_MS } from "./adms";

const t = (ms: number) => new Date(1_700_000_000_000 + ms);

describe("unregistered device notice dismiss", () => {
  it("keeps the same attempt while the device keeps retrying", () => {
    const prev = { at: t(0), since: t(-60_000) };
    expect(attemptSince(prev, t(30_000))).toEqual(t(-60_000));
  });
  it("starts a new attempt after a quiet gap", () => {
    const prev = { at: t(0), since: t(-60_000) };
    expect(attemptSince(prev, t(RETRY_GAP_MS))).toEqual(t(RETRY_GAP_MS));
    expect(attemptSince(undefined, t(5))).toEqual(t(5));
  });
  it("hides a dismissed device until it tries again 1 minute or more later", () => {
    expect(isDismissed({ at: t(0) }, undefined)).toBe(false);
    expect(isDismissed({ at: t(0) }, t(1000))).toBe(true); // last try was before the dismiss
    expect(isDismissed({ at: t(1000 + DISMISS_MS - 1) }, t(1000))).toBe(true);
    expect(isDismissed({ at: t(1000 + DISMISS_MS) }, t(1000))).toBe(false);
  });
});
