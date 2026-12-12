"use client";
import { useState } from "react";

/**
 * Supervisor stores: one tick box per store plus "All stores" (which also covers stores added later).
 * Sends all_stores=1 and store_ids=<id> for each ticked store, to the form named by `form` (or the enclosing form).
 */
export function StorePicker({ stores, selected, allStores, label, form, idleText, allNote = "(also stores added later)", taken = {}, allTaken }: {
  stores: { id: string; name: string }[]; selected: string[]; allStores: boolean; label: string; form?: string; idleText?: string;
  /** Text after "All stores". */ allNote?: string;
  /** store id → why it can't be ticked here (it is already in another entry). Shown greyed out. */ taken?: Record<string, string>;
  /** Why "All stores" can't be ticked here (another entry already has it). */ allTaken?: string;
}) {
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
        <label className={allTaken && !all ? "store-all muted" : "store-all"}>
          <input type="checkbox" form={form} name="all_stores" value="1" checked={all} disabled={!!allTaken && !all} onChange={(e) => setAll(e.target.checked)} />
          <span>All stores <span className="muted">{allTaken && !all ? allTaken : allNote}</span></span>
        </label>
        {stores.map((s) => {
          const busy = taken[s.id] && !picked.includes(s.id);
          return (
            <label key={s.id} className={all || busy ? "muted" : undefined}>
              <input type="checkbox" form={form} name="store_ids" value={s.id} checked={!busy && (all || picked.includes(s.id))} disabled={all || !!busy} onChange={() => flip(s.id)} />
              <span>{s.name}{busy && <span className="muted"> ({taken[s.id]})</span>}</span>
            </label>
          );
        })}
        {!all && picked.length > 0 && <button type="button" className="link-button" onClick={() => setPicked([])}>Clear</button>}
      </div>
    </details>
  );
}
