"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";

function Confirm() {
  const { pending } = useFormStatus();
  return <button type="submit" className="danger small-btn" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button>;
}

/** Two-step delete for one staff-added time entry (the server checks permission again). */
export function DeleteEntry({ action, id, view, label }: { action: (fd: FormData) => Promise<void>; id: string; view: string; label: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="danger small-btn" onClick={() => setAsking(true)} aria-label={`Delete ${label}`}>Delete</button>;
  return (
    <form action={action} className="inline device-confirm">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="view" value={view} />
      <span title={label}>Delete this entry?</span>
      <Confirm />
      <button type="button" className="secondary small-btn" onClick={() => setAsking(false)}>Keep</button>
    </form>
  );
}
