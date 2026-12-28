"use client";
import { useState } from "react";
import { bulkDeleteEmployees } from "./actions";

/** Admin-only "Delete ticked" with a backup reminder and a typed DELETE confirmation. Lives inside the bulk form. */
export function BulkDelete({ formId }: { formId: string }) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const ticked = () => document.querySelectorAll(`#${formId} input[type=checkbox][name="ids"]:checked`).length;
  if (!open) {
    return (
      <button type="button" className="danger small-btn" onClick={() => { setCount(ticked()); setOpen(true); }}>
        Delete Selected
      </button>
    );
  }
  return (
    <div className="bulk-delete card danger stack-sm">
      <b>Delete {count} selected employee{count === 1 ? "" : "s"} permanently?</b>
      <p>
        <b>Back up first.</b> Make a database backup before you continue (on the Ubuntu server, run the update script or your
        backup command; on Supabase, use Database → Backups). Deleting removes each profile, schedule and attendance summary and
        can&apos;t be undone. Raw clock-in records are kept. Employees with payroll or cash advance records are skipped. If someone
        just left, set their status to <b>Separated / inactive</b> instead.
      </p>
      {count === 0 && <p className="error">No employees are selected. Tick them in the list first.</p>}
      <label className="check-label"><input type="checkbox" name="backup_ok" /> I made a backup</label>
      <label><span>Type <b>DELETE</b> to confirm</span><input name="confirm_delete" autoComplete="off" className="small"
        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); /* Enter would submit the status form instead */ }} /></label>
      <div className="inline">
        <button type="submit" className="danger" formAction={bulkDeleteEmployees} disabled={count === 0}>Delete permanently</button>
        <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
