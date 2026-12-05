"use client";
import { useEffect, useState } from "react";

/** A highlighted notice (red error or green success) that flashes and then disappears after `seconds`. */
export function FlashNotice({ text, seconds = 10, kind = "error" }: { text: string; seconds?: number; kind?: "error" | "success" }) {
  const [show, setShow] = useState(true);
  useEffect(() => {
    setShow(true);
    const t = setTimeout(() => setShow(false), seconds * 1000);
    return () => clearTimeout(t);
  }, [text, seconds]);
  if (!show) return null;
  return (
    <p className={`notice ${kind} flash`} role={kind === "error" ? "alert" : "status"} style={{ animationIterationCount: Math.round(seconds / 0.6) }}>
      <strong>{kind === "error" ? "⚠" : "✓"} {text}</strong>
    </p>
  );
}
