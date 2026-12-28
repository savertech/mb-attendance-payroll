import { describe, expect, it } from "vitest";
import { cookieName } from "./cookie-name";

describe("cookieName", () => {
  it("keeps the original name when no suffix is set", () => {
    expect(cookieName("mb_session", undefined)).toBe("mb_session");
    expect(cookieName("mb_session", "")).toBe("mb_session");
  });
  it("adds a cleaned-up suffix per copy", () => {
    expect(cookieName("mb_session", "friend2")).toBe("mb_session_friend2");
    expect(cookieName("mb_kiosk", " Friend-2 ")).toBe("mb_kiosk_friend2");
  });
});
