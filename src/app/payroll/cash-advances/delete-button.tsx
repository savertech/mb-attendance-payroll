"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";

function Confirm() {
  const { pending } = useFormStatus();
  return <button type="submit" className="danger small-btn" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button>;
}

/** Two-step delete for one cash advance (admins only; the server checks again). */
export function DeleteAdvance({ action, id, label }: { action: (fd: FormData) => Promise<void>; id: string; label: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="danger small-btn" onClick={() => setAsking(true)} aria-label={`Delete cash advance of ${label}`}>Delete</button>;
  return (
    <form action={action} className="inline device-confirm">
      <input type="hidden" name="id" value={id} />
      <span title={label}>Delete for good?</span>
      <Confirm />
      <button type="button" className="secondary small-btn" onClick={() => setAsking(false)}>Keep</button>
    </form>
  );
}
