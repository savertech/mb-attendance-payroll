"use client";
import { useEffect, useState, type ReactNode } from "react";

/** Row checkboxes on screen: rows hidden by a table search are left out, so "select all" never ticks them. */
const boxes = (formId: string) =>
  Array.from(document.querySelectorAll<HTMLInputElement>(`#${formId} input[name="sel"]`)).filter((x) => !x.closest("tr")?.hidden);

/** Select-all checkbox for the header. Keeps itself in sync with the row checkboxes. */
export function SelectAll({ formId }: { formId: string }) {
  const [state, setState] = useState<"none" | "some" | "all">("none");
  useEffect(() => {
    const form = document.getElementById(formId);
    const sync = () => {
      const b = boxes(formId);
      const n = b.filter((x) => x.checked).length;
      setState(n === 0 ? "none" : n === b.length ? "all" : "some");
    };
    sync();
    form?.addEventListener("change", sync);
    return () => form?.removeEventListener("change", sync);
  }, [formId]);
  return (
    <input
      type="checkbox"
      aria-label="Select all"
      checked={state === "all"}
      ref={(el) => { if (el) el.indeterminate = state === "some"; }}
      onChange={(e) => {
        const on = e.target.checked;
        boxes(formId).forEach((b) => { b.checked = on; });
        document.getElementById(formId)?.dispatchEvent(new Event("change", { bubbles: true }));
      }}
    />
  );
}

/** "Approve selected" / "Reject selected" bar, disabled until something is ticked. */
export function BulkBar({ formId, children }: { formId: string; children?: ReactNode }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const form = document.getElementById(formId);
    const sync = () => setCount(boxes(formId).filter((x) => x.checked).length);
    sync();
    form?.addEventListener("change", sync);
    return () => form?.removeEventListener("change", sync);
  }, [formId]);
  return (
    <div className="bulk-bar">
      <span className="muted">{count === 0 ? "Tick rows to approve or reject several at once." : `${count} selected`}</span>
      {children}
      <button type="submit" form={formId} name="bulk" value="approve" disabled={count === 0}>Approve selected</button>
      <button type="submit" form={formId} name="bulk" value="reject" className="secondary" disabled={count === 0}>Reject selected</button>
    </div>
  );
}
