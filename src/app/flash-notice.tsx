"use client";
import { useEffect, useState } from "react";

/** A red error notice that flashes and then disappears after `seconds`. */
export function FlashNotice({ text, seconds = 10 }: { text: string; seconds?: number }) {
  const [show, setShow] = useState(true);
  useEffect(() => {
    setShow(true);
    const t = setTimeout(() => setShow(false), seconds * 1000);
    return () => clearTimeout(t);
  }, [text, seconds]);
  if (!show) return null;
  return <p className="notice error flash" role="alert" style={{ animationIterationCount: Math.round(seconds / 0.6) }}><strong>⚠ {text}</strong></p>;
}
