"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";

function Confirm() {
  const { pending } = useFormStatus();
  return <button type="submit" className="danger small-btn" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button>;
}

/** Two-step delete for one holiday (click Delete, then Yes). */
export function DeleteHoliday({ action, date, name }: { action: (fd: FormData) => Promise<void>; date: string; name: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="danger small-btn" onClick={() => setAsking(true)} aria-label={`Delete holiday ${name}`}>Delete</button>;
  return (
    <form action={action} className="inline device-confirm">
      <input type="hidden" name="old_date" value={date} />
      <input type="hidden" name="old_name" value={name} />
      <span>Delete <b>{name}</b>?</span>
      <Confirm />
      <button type="button" className="secondary small-btn" onClick={() => setAsking(false)}>Cancel</button>
    </form>
  );
}
