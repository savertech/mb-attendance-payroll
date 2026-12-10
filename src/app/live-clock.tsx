"use client";
import { useEffect, useState } from "react";

const dateFmt = { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" } as const;
const timeFmt = { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "Asia/Manila" } as const;

/** Live Manila date and time for the top bar. Fills in after load so server and browser never disagree. */
export function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="live-clock" aria-live="off" title="Philippine time">
      {now && (<>
        <span className="live-clock-date">{now.toLocaleDateString("en-PH", dateFmt)}</span>
        <span className="live-clock-time">{now.toLocaleTimeString("en-PH", timeFmt)}</span>
      </>)}
    </div>
  );
}
