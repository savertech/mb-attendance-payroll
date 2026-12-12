"use client";
import { useEffect, useState } from "react";

type Theme = "light" | "dark";
const KEY = "mb-theme";

/** Runs before the page paints (in <head>) so a saved choice applies without a flash. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

function current(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Light / dark switch in the top bar. The choice is remembered in this browser. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => setTheme(current()), []);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem(KEY, next); } catch {}
        setTheme(next);
      }}
    >
      <span aria-hidden>{theme === "dark" ? "☀️" : "🌙"}</span>
      <span className="theme-label">{theme === null ? "Theme" : theme === "dark" ? "Light mode" : "Dark mode"}</span>
    </button>
  );
}
