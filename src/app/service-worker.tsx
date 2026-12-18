"use client";
import { useEffect } from "react";

/** Registers /sw.js so phones can install the app. Browsers only allow it on HTTPS (or localhost). */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
