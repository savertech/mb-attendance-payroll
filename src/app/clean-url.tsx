"use client";
import { useEffect } from "react";

/**
 * Takes one-time notices (e.g. ?msg= and ?error=) out of the address bar once the page has shown them,
 * so reloading the page, reopening the phone app or going back later doesn't show an old message again.
 */
export function CleanUrl({ params = ["msg", "error"] }: { params?: string[] }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    let changed = false;
    for (const p of params) if (url.searchParams.has(p)) { url.searchParams.delete(p); changed = true; }
    if (changed) window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  });
  return null;
}
