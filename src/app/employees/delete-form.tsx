"use client";
import { useActionState } from "react";
import { deleteEmployee } from "./actions";

export function DeleteEmployee({ id, employeeNo, blocked }: { id: string; employeeNo: string; blocked: string | null }) {
  const [state, action, pending] = useActionState(deleteEmployee, null);
  return (
    <details className="card danger">
      <summary>Delete employee</summary>
      {blocked ? (
        <p>{blocked}</p>
      ) : (
        <form action={action} className="stack-sm">
          <p>
            This permanently removes the profile, schedule and attendance summaries. Raw clock-in records are kept but no longer
            linked to anyone. This can&apos;t be undone. If the person just left, set their status to <b>Separated / inactive</b> instead.
          </p>
          <input type="hidden" name="id" value={id} />
          <label>Type <b>{employeeNo}</b> to confirm<input name="confirm" autoComplete="off" required /></label>
          {state?.error && <p className="error">{state.error}</p>}
          <div><button type="submit" className="danger" disabled={pending}>{pending ? "Deleting…" : "Delete permanently"}</button></div>
        </form>
      )}
    </details>
  );
}
