"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { punchAction } from "./actions";

const time = (d: Date) => d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });

export function KioskForm({ storeName }: { storeName: string }) {
  const [state, action, pending] = useActionState(punchAction, null);
  const [now, setNow] = useState<Date | null>(null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  // Clear the form a few seconds after each result so the next person can clock in.
  useEffect(() => {
    if (!state) return;
    const t = setTimeout(() => form.current?.reset(), state.ok ? 100 : 3000);
    return () => clearTimeout(t);
  }, [state]);

  return (
    <div className="kiosk card">
      <div className="muted">{storeName}</div>
      <div className="clock">{now ? now.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "Asia/Manila" }) : " "}</div>
      <div className="muted">{now?.toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", timeZone: "Asia/Manila" })}</div>
      <form ref={form} action={action} className="kiosk-form">
        <label>Employee ID<input name="employee_no" autoComplete="off" autoCapitalize="characters" required /></label>
        <label>PIN<input name="pin" type="password" inputMode="numeric" pattern="\d{4,6}" autoComplete="off" required /></label>
        <button type="submit" disabled={pending}>{pending ? "Saving…" : "Clock in / out"}</button>
      </form>
      {state && (
        <div className={`kiosk-result ${state.ok ? (state.direction === "in" ? "in" : "out") : "err"}`} role="status">
          {state.ok
            ? <>{state.duplicate ? "Already recorded: " : ""}<b>{state.name}</b> clocked <b>{state.direction.toUpperCase()}</b> at {time(new Date(state.at))}</>
            : state.error}
        </div>
      )}
    </div>
  );
}
