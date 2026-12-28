"use client";
import { useEffect, useState } from "react";
import { INSTALL_STEPS, installGuide, type InstallGuide } from "@/lib/install-steps";
import { INSTALL_CHANGE } from "../install-prompt";

/** "Install app" under the sign-in form. Opens the browser's install window, or shows the steps where there is none
 *  (iPhone, or Chrome before it is ready). Hidden inside the installed app and on computers that can't install it. */
export function InstallApp() {
  const [guide, setGuide] = useState<InstallGuide | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);
  const [inApp, setInApp] = useState(true); // hidden until checked in the browser
  const [installed, setInstalled] = useState(false);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    setInApp(window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
    setGuide(installGuide(navigator.userAgent, navigator.maxTouchPoints));
    const update = () => setCanPrompt(Boolean(window.mbInstallPrompt));
    const done = () => { setInstalled(true); setShowSteps(false); };
    update();
    window.addEventListener(INSTALL_CHANGE, update);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener(INSTALL_CHANGE, update);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  if (inApp) return null;
  if (installed) return <p className="install-app muted" role="status">Installed. Open MB Attendance from its icon.</p>;
  if (!canPrompt && !guide) return null;

  async function install() {
    const offer = window.mbInstallPrompt;
    if (!offer) { setShowSteps((s) => !s); return; }
    window.mbInstallPrompt = null; // an offer can only be used once
    setShowSteps(false);
    try { await offer.prompt(); } catch { setShowSteps(true); }
    setCanPrompt(Boolean(window.mbInstallPrompt));
  }

  return (
    <div className="install-app">
      <button type="button" className="secondary" onClick={install} aria-expanded={canPrompt ? undefined : showSteps}>Install app</button>
      {showSteps && guide && <ol>{INSTALL_STEPS[guide].map((s) => <li key={s}>{s}</li>)}</ol>}
    </div>
  );
}
