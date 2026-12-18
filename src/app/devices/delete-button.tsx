"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteDevice } from "./actions";

function Confirm() {
  const { pending } = useFormStatus();
  return <button type="submit" className="danger small-btn" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button>;
}

export function DeleteDevice({ id, serial, punches }: { id: string; serial: string; punches: number }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="danger small-btn" onClick={() => setAsking(true)} aria-label={`Delete device ${serial}`}>Delete</button>;
  }
  return (
    <form action={deleteDevice} className="inline device-confirm">
      <input type="hidden" name="id" value={id} />
      <span>Delete {serial}?{punches > 0 ? ` Its ${punches} punches are kept.` : ""}</span>
      <Confirm />
      <button type="button" className="secondary small-btn" onClick={() => setAsking(false)}>Cancel</button>
    </form>
  );
}
