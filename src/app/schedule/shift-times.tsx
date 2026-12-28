"use client";
import { createContext, useContext, useState, type ReactNode } from "react";

const TimesContext = createContext<{ shown: boolean; setShown: (shown: boolean) => void }>({ shown: true, setShown: () => {} });

/**
 * Holds the "Show shift times" choice for the roster. Only the wording of the drop-downs changes, without
 * reloading the page, so shifts picked but not yet saved are kept. Times are shown again on every fresh page.
 */
export function ShiftTimesProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(true);
  return <TimesContext value={{ shown, setShown }}>{children}</TimesContext>;
}

export function ShiftTimesSwitch() {
  const { shown, setShown } = useContext(TimesContext);
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={shown} onChange={(e) => setShown(e.target.checked)} />
      Show shift times
    </label>
  );
}

/** One shift in a roster drop-down: "AM 08:00–18:00", or just "AM" while times are hidden. */
export function ShiftOption({ id, name, times, color }: { id: string; name: string; times: string; color: string }) {
  const { shown } = useContext(TimesContext);
  return <option value={id} style={{ backgroundColor: color }}>{shown ? `${name} ${times}` : name}</option>;
}

/** Shift times listed under the roster on phones held sideways, where each box shows only the shift name. */
export function ShiftLegend({ shifts }: { shifts: { id: string; name: string; times: string; color: string }[] }) {
  const { shown } = useContext(TimesContext);
  if (!shown) return null;
  return (
    <div className="roster-legend no-print">
      {shifts.map((s) => <span key={s.id}><span className="shift-dot" style={{ backgroundColor: s.color }} />{s.name} {s.times}</span>)}
    </div>
  );
}
