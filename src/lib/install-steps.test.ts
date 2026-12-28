import { describe, expect, it } from "vitest";
import { installGuide } from "./install-steps";

const CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const MESSENGER = "Mozilla/5.0 (Linux; Android 14; SM-A155F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/480.0;]";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

describe("installGuide", () => {
  it("knows Android Chrome from Messenger's own browser", () => {
    expect(installGuide(CHROME)).toBe("android");
    expect(installGuide(MESSENGER)).toBe("android-in-app");
  });
  it("knows iPhones, and iPads that say they are a Mac", () => {
    expect(installGuide(IPHONE, 5)).toBe("ios");
    expect(installGuide(`${IPHONE} [FBAN/MessengerForiOS;FBAV/480.0]`, 5)).toBe("ios-in-app");
    expect(installGuide(MAC, 5)).toBe("ios");
  });
  it("gives computers no guide", () => {
    expect(installGuide(MAC, 0)).toBeNull();
    expect(installGuide(WINDOWS, 10)).toBeNull();
  });
});
