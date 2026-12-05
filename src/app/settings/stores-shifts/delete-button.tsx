"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteShift, deleteStore } from "./actions";

function Confirm() {
  const { pending } = useFormStatus();
  return <button type="submit" className="danger small-btn" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button>;
}

/** Two-step delete: click Delete, type DELETE, confirm. The server re-checks everything. */
export function DeleteRow({ kind, id, name }: { kind: "store" | "shift"; id: string; name: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="danger small-btn" onClick={() => setAsking(true)} aria-label={`Delete ${kind} ${name}`}>Delete</button>;
  }
  return (
    <form action={kind === "store" ? deleteStore : deleteShift} className="inline device-confirm">
      <input type="hidden" name="id" value={id} />
      <span>Delete {kind} <b>{name}</b>? Type DELETE:</span>
      <input name="confirm" className="xs" autoComplete="off" aria-label="Type DELETE to confirm" autoFocus />
      <Confirm />
      <button type="button" className="secondary small-btn" onClick={() => setAsking(false)}>Cancel</button>
    </form>
  );
}
