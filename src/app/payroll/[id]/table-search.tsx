"use client";
import { useState } from "react";

/** Type-to-filter box for the rows of a table: rows carry data-search with the text to match (name and ID). */
export function TableSearch({ tableId, placeholder }: { tableId: string; placeholder: string }) {
  const [shown, setShown] = useState<number | null>(null);
  const filter = (q: string) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = document.querySelectorAll<HTMLTableRowElement>(`#${tableId} tbody tr[data-search]`);
    let n = 0;
    rows.forEach((r) => {
      const hit = words.every((w) => (r.dataset.search ?? "").includes(w));
      r.hidden = !hit;
      if (hit) n++;
    });
    setShown(words.length ? n : null);
  };
  return (
    <div className="table-search no-print">
      <input type="search" placeholder={placeholder} aria-label={placeholder} onChange={(e) => filter(e.target.value)} />
      {shown !== null && <span className="muted">{shown === 0 ? "No employee matches." : `${shown} shown`}</span>}
    </div>
  );
}
