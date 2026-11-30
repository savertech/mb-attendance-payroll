"use client";
import { useActionState } from "react";
import { importAction } from "./actions";

const dt = (s?: string | null) =>
  s ? new Date(s).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }) : "";

export function ImportForm() {
  const [results, action, pending] = useActionState(importAction, null);
  return (
    <>
      <form action={action} className="card stack">
        <label>Attendance files (.dat, .txt, .csv, .xlsx)
          <input type="file" name="files" multiple accept=".dat,.txt,.csv,.xlsx,.xls" required />
        </label>
        <div><button type="submit" disabled={pending}>{pending ? "Importing…" : "Import"}</button></div>
      </form>
      {results?.map((r, i) => (
        <section key={i} className={`card stack ${r.error ? "import-err" : ""}`}>
          {r.file && <b>{r.file}</b>}
          {r.error ? <p>{r.error}</p> : (
            <p>
              {r.inserted} new punch{r.inserted === 1 ? "" : "es"} imported, {r.duplicates} already in the system
              {r.from && <> · {dt(r.from)} to {dt(r.to)}</>}
            </p>
          )}
          {!!r.unknownUserIds?.length && (
            <p className="warnbox">
              {r.unknownUserIds.length} device user ID(s) don&apos;t match any employee yet: {r.unknownUserIds.slice(0, 30).join(", ")}
              {r.unknownUserIds.length > 30 ? "…" : ""}. Their punches are saved and will be linked automatically once you enter
              the ID as the employee&apos;s device ID (store page → Manual time entry, PINs and device IDs).
            </p>
          )}
          {!!r.skipped && <p className="muted">{r.skipped} line(s) skipped, e.g. {r.skippedSample?.join(" · ")}</p>}
        </section>
      ))}
    </>
  );
}
