"use client";
import { useEffect, useState, type ReactNode } from "react";

const KEY = "payslip-show-shift";

/**
 * "Show shift column" switch above the payslip's time record. Hides the cells marked col-shift, on screen and in print.
 * The choice is remembered on this device, so it doesn't have to be set again on every payslip.
 */
export function ShiftColumn({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    try { setShown(localStorage.getItem(KEY) !== "0"); } catch { /* storage blocked: keep it shown */ }
  }, []);
  const change = (on: boolean) => {
    setShown(on);
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* not remembered */ }
  };
  return (
    <div className={shown ? undefined : "hide-shift"}>
      <div className="shift-switch no-print">
        <label className="switch">
          <input type="checkbox" role="switch" checked={shown} onChange={(e) => change(e.target.checked)} />
          Show shift column
        </label>
      </div>
      {children}
    </div>
  );
}
