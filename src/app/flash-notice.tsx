"use client";
import { useEffect, useState } from "react";

/** A highlighted notice (red error or green success, with an icon) that blinks or pulses, then disappears after `seconds`. */
export function FlashNotice({ text, seconds = 10, kind = "error" }: { text: string; seconds?: number; kind?: "error" | "success" }) {
  const [show, setShow] = useState(true);
  useEffect(() => {
    setShow(true);
    const t = setTimeout(() => setShow(false), seconds * 1000);
    return () => clearTimeout(t);
  }, [text, seconds]);
  if (!show) return null;
  return (
    <p
      className={`notice ${kind} flash`}
      role={kind === "error" ? "alert" : "status"}
      // Errors keep blinking until they disappear; successes pop in and pulse (globals.css).
      style={kind === "error" ? { animation: `notice-in .35s ease-out, notice-flash .6s ease-in-out .35s ${Math.round(seconds / 0.6)}` } : undefined}
    >
      {text}
    </p>
  );
}
