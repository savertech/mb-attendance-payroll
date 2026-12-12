"use client";
import { useState } from "react";

/**
 * Supervisor stores: one tick box per store plus "All stores" (which also covers stores added later).
 * Sends all_stores=1 and store_ids=<id> for each ticked store, to the form named by `form` (or the enclosing form).
 */
export function StorePicker({ stores, selected, allStores, label, form, idleText }: { stores: { id: string; name: string }[]; selected: string[]; allStores: boolean; label: string; form?: string; idleText?: string }) {
  const [all, setAll] = useState(allStores);
  const [picked, setPicked] = useState<string[]>(selected);
  const names = stores.filter((s) => picked.includes(s.id)).map((s) => s.name);
  const changed = all !== allStores || (!all && (picked.length !== selected.length || picked.some((id) => !selected.includes(id))));
  const picks = all ? "All stores" : names.length === 0 ? "Pick stores" : names.length <= 2 ? names.join(", ") : `${names.length} stores picked`;
  // In the accounts table the saved stores are shown beside this, so it only says "Change stores" until something changes.
  const summary = idleText && !changed ? idleText : idleText ? `${picks} (press Save)` : picks;
  const flip = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <details className="store-picker">
      <summary aria-label={label}>{summary}</summary>
      <div className="store-picker-list">
        <label className="store-all">
          <input type="checkbox" form={form} name="all_stores" value="1" checked={all} onChange={(e) => setAll(e.target.checked)} />
          <span>All stores <span className="muted">(also stores added later)</span></span>
        </label>
        {stores.map((s) => (
          <label key={s.id} className={all ? "muted" : undefined}>
            <input type="checkbox" form={form} name="store_ids" value={s.id} checked={all || picked.includes(s.id)} disabled={all} onChange={() => flip(s.id)} />
            <span>{s.name}</span>
          </label>
        ))}
        {!all && picked.length > 0 && <button type="button" className="link-button" onClick={() => setPicked([])}>Clear</button>}
      </div>
    </details>
  );
}
