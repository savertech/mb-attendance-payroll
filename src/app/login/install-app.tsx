"use client";
import { useEffect, useState } from "react";
import { INSTALL_STEPS, installGuide, type InstallGuide } from "@/lib/install-steps";
import { INSTALL_CHANGE } from "../install-prompt";

type State = "idle" | "waiting" | "steps" | "installed";

// Chrome only allows its install window after a tap and about 30 seconds on the site (counted over all visits).
// After this long without an offer, the steps are shown instead.
const WAIT_MS = 60_000;

/** True if the phone says this app is already installed (Chrome then never offers it again). */
async function alreadyInstalled(): Promise<boolean> {
  const nav = navigator as { getInstalledRelatedApps?: () => Promise<unknown[]> };
  try { return ((await nav.getInstalledRelatedApps?.()) ?? []).length > 0; } catch { return false; }
}

/** "Install app" under the sign-in form. Opens the browser's own install window; if the browser isn't ready to offer it,
 *  waits for it. Steps are shown only where there is no such window (iPhone, Messenger) or it never came.
 *  Hidden inside the installed app and on computers that can't install it. */
export function InstallApp() {
  const [guide, setGuide] = useState<InstallGuide | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);
  const [inApp, setInApp] = useState(true); // hidden until checked in the browser
  const [state, setState] = useState<State>("idle");

  useEffect(() => {
    setInApp(window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
    setGuide(installGuide(navigator.userAgent, navigator.maxTouchPoints));
    const update = () => setCanPrompt(Boolean(window.mbInstallPrompt));
    const done = () => setState("installed");
    update();
    window.addEventListener(INSTALL_CHANGE, update);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener(INSTALL_CHANGE, update);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  useEffect(() => {
    if (state !== "waiting") return;
    if (canPrompt) {
      // The offer came: open it now if the tap still counts, otherwise the button asks for one more tap.
      if (navigator.userActivation?.isActive) void openWindow();
      return;
    }
    const timer = setTimeout(() => setState("steps"), WAIT_MS);
    return () => clearTimeout(timer);
  }, [state, canPrompt]);

  async function openWindow() {
    const offer = window.mbInstallPrompt;
    if (!offer) return;
    window.mbInstallPrompt = null; // an offer can only be used once
    setState("idle");
    try { await offer.prompt(); } catch { setState("steps"); }
    setCanPrompt(Boolean(window.mbInstallPrompt));
  }

  async function install() {
    if (window.mbInstallPrompt) return openWindow();
    if (state === "steps") { setState("idle"); return; }
    if (guide !== "android" || !("onbeforeinstallprompt" in window) || !window.isSecureContext) { setState("steps"); return; }
    setState("waiting");
    if (await alreadyInstalled()) setState("installed");
  }

  if (inApp) return null;
  if (state === "installed") return <p className="install-app muted" role="status">MB Attendance is installed on this device. Open it from its icon. No icon on the home screen? Look in your list of all apps.</p>;
  if (!canPrompt && !guide) return null;

  const waiting = state === "waiting" && !canPrompt;
  return (
    <div className="install-app">
      <button type="button" className="secondary" onClick={install} disabled={waiting}>
        {waiting ? "Getting ready to install…" : state === "waiting" ? "Ready. Tap to install" : "Install app"}
      </button>
      <div role="status">
        {waiting && <p className="muted">The first time, this takes about 30 seconds. Please stay on this page.</p>}
        {state === "steps" && guide && <ol>{INSTALL_STEPS[guide].map((s) => <li key={s}>{s}</li>)}</ol>}
      </div>
    </div>
  );
}
