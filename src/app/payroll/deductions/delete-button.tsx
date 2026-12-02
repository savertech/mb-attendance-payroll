"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteDeduction } from "./actions";

function Confirm() {
  const { pending } = useFormStatus();
  return <button type="submit" className="danger small-btn" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button>;
}

export function DeleteDeduction({ id, back, what }: { id: string; back: string; what: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="link-button danger-link" onClick={() => setAsking(true)} aria-label={`Delete ${what}`}>Delete</button>;
  }
  return (
    <form action={deleteDeduction} className="delete-confirm">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <span>Delete {what}?</span>
      <span className="inline">
        <Confirm />
        <button type="button" className="secondary small-btn" onClick={() => setAsking(false)}>Cancel</button>
      </span>
    </form>
  );
}
