// What the sign-in page's "Install app" button tells people when the browser can't open its own install window.
export type InstallGuide = "android" | "android-in-app" | "ios" | "ios-in-app";

/** The guide for this browser, or null on computers (the button then shows only if the browser offers to install). */
export function installGuide(userAgent: string, touchPoints = 0): InstallGuide | null {
  // Browsers inside Messenger, Facebook and Instagram can't install apps.
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|; wv\)/.test(userAgent);
  if (/Android/.test(userAgent)) return inApp ? "android-in-app" : "android";
  // iPads say they are a Mac; a real Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return inApp ? "ios-in-app" : "ios";
  return null;
}

export const INSTALL_STEPS: Record<InstallGuide, string[]> = {
  android: [
    "Tap the ⋮ menu at the top right of Chrome.",
    "Tap Install app, or Add to Home screen and then Install.",
    "Open MB Attendance from its new icon. If the icon is already on your phone, just open that.",
  ],
  "android-in-app": [
    "Tap the ⋮ or ••• menu at the top right, then Open in Chrome (or Open in browser).",
    "Tap Install app again there.",
  ],
  ios: [
    "Tap the Share button (a square with an arrow pointing up).",
    "Scroll down and tap Add to Home Screen, then Add.",
    "Open MB Attendance from its new icon and sign in there.",
  ],
  "ios-in-app": [
    "Tap the ••• menu, then Open in Safari (or Open in browser).",
    "Tap Install app again there.",
  ],
};
