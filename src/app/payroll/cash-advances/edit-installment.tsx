"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";

function Save() {
  const { pending } = useFormStatus();
  return <button type="submit" className="small-btn" disabled={pending}>{pending ? "Saving…" : "Save"}</button>;
}

/**
 * Small Edit link under a Per cutoff amount (admins only; the server checks again). Asks whether the new amount
 * is for the current cutoff only (later cutoffs go back to the regular amount) or for this and all succeeding cutoffs.
 */
export function EditInstallment({ action, id, current, regular, cutoff, label }: {
  action: (fd: FormData) => Promise<void>; id: string; current: number; regular: number; cutoff: string; label: string;
}) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="link-btn" onClick={() => setOpen(true)} aria-label={`Edit per cutoff amount of ${label}`}>Edit</button>;
  return (
    <form action={action} className="ca-edit">
      <input type="hidden" name="id" value={id} />
      <label>New per cutoff (₱)<input type="number" name="installment" min="0.01" step="0.01" defaultValue={current} required autoFocus /></label>
      <label className="ca-edit-opt"><input type="radio" name="scope" value="once" defaultChecked /> <span>Current cutoff only, {cutoff} <span className="muted">(then back to {regular.toLocaleString("en-PH", { style: "currency", currency: "PHP" })})</span></span></label>
      <label className="ca-edit-opt"><input type="radio" name="scope" value="all" /> <span>This and all succeeding cutoffs</span></label>
      <div className="ca-edit-btns">
        <Save />
        <button type="button" className="secondary small-btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
