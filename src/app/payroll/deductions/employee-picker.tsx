"use client";
import { useMemo, useRef, useState } from "react";

export type PickEmp = { id: string; label: string; storeId: string; store: string; position: string | null; rateType: string; status: string | null };

/** Type-to-search box for one employee. Submits the chosen id as `employee_id`. */
function OnePicker({ emps }: { emps: PickEmp[] }) {
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<PickEmp | null>(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return emps.filter((e) => words.every((w) => e.label.toLowerCase().includes(w))).slice(0, 50);
  }, [emps, text]);

  const pick = (e: PickEmp) => {
    setChosen(e);
    setText(e.label);
    setOpen(false);
    input.current?.setCustomValidity("");
  };

  return (
    <div className="emp-picker">
      <input
        ref={input}
        type="text"
        value={text}
        placeholder="Type a name, ID or store…"
        autoComplete="off"
        required
        aria-label="Employee"
        role="combobox"
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(ev) => {
          setText(ev.target.value);
          setChosen(null);
          setOpen(true);
          setHi(0);
          ev.target.setCustomValidity("Pick an employee from the list.");
        }}
        onKeyDown={(ev) => {
          if (ev.key === "ArrowDown") { ev.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, matches.length - 1)); }
          else if (ev.key === "ArrowUp") { ev.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (ev.key === "Enter" && open && matches[hi]) { ev.preventDefault(); pick(matches[hi]); }
          else if (ev.key === "Escape") setOpen(false);
        }}
      />
      <input type="hidden" name="employee_id" value={chosen?.id ?? ""} />
      {open && !chosen && (
        <ul className="emp-picker-list" role="listbox">
          {matches.length === 0 && <li className="muted">No employee matches.</li>}
          {matches.map((e, k) => (
            <li
              key={e.id}
              role="option"
              aria-selected={k === hi}
              className={k === hi ? "hi" : ""}
              onMouseDown={(ev) => { ev.preventDefault(); pick(e); }}
              onMouseEnter={() => setHi(k)}
            >
              {e.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Checklist of employees with store / position / pay type filters and Select all. Submits each as `employee_id`. */
/** Per-employee boxes shown under the selection (Several mode); each posts as "<key>:<employee id>". */
/** `follows`: copy that field's value as it is typed, until this box is edited by hand. */
export type PerEmpField = { key: string; label: string; follows?: string };
const DEFAULT_FIELDS: PerEmpField[] = [{ key: "amt", label: "Amount" }];

function ManyPicker({ emps, fields }: { emps: PickEmp[]; fields: PerEmpField[] }) {
  const [store, setStore] = useState("");
  const [position, setPosition] = useState("");
  const [rateType, setRateType] = useState("");
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [amounts, setAmounts] = useState<Record<string, string>>({}); // per-employee values by "<key>:<id>", kept if unticked and ticked again
  const [edited, setEdited] = useState<Set<string>>(new Set()); // follower boxes typed in by hand
  const change = (key: string, id: string, v: string) => {
    const next = { ...amounts, [`${key}:${id}`]: v };
    for (const f of fields) if (f.follows === key && !edited.has(`${f.key}:${id}`)) next[`${f.key}:${id}`] = v;
    if (fields.some((f) => f.key === key && f.follows)) setEdited(new Set(edited).add(`${key}:${id}`));
    setAmounts(next);
  };
  const guard = useRef<HTMLInputElement>(null);

  const stores = useMemo(() => [...new Map(emps.map((e) => [e.storeId, e.store])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [emps]);
  const statuses = useMemo(() => [...new Set(emps.map((e) => e.status).filter((x): x is string => !!x))].sort(), [emps]);
  const positions = useMemo(() => [...new Set(emps.map((e) => e.position).filter((p): p is string => !!p))].sort(), [emps]);
  const shown = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return emps.filter((e) =>
      (!store || e.storeId === store) && (!position || e.position === position) && (!rateType || e.rateType === rateType) &&
      (!status || (status === "none" ? !e.status : e.status === status)) &&
      words.every((w) => e.label.toLowerCase().includes(w)));
  }, [emps, store, position, rateType, status, text]);

  const update = (next: Set<string>) => {
    setSel(next);
    guard.current?.setCustomValidity(next.size ? "" : "Pick at least one employee.");
  };
  const allShownPicked = shown.length > 0 && shown.every((e) => sel.has(e.id));

  return (
    <div className="emp-many">
      <div className="emp-many-filters">
        <select value={store} onChange={(e) => setStore(e.target.value)} aria-label="Filter by store">
          <option value="">All stores</option>
          {stores.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        {positions.length > 0 && (
          <select value={position} onChange={(e) => setPosition(e.target.value)} aria-label="Filter by position">
            <option value="">All positions</option>
            {positions.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by employment status">
          <option value="">All employment statuses</option>
          {statuses.map((x) => <option key={x} value={x}>{x}</option>)}
          <option value="none">Status not set</option>
        </select>
        <select value={rateType} onChange={(e) => setRateType(e.target.value)} aria-label="Filter by pay type">
          <option value="">Daily and hourly</option>
          <option value="daily">Daily rate</option>
          <option value="hourly">Hourly rate</option>
        </select>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search name or ID" aria-label="Search employees" />
      </div>
      <div className="emp-many-bar">
        <button type="button" className="secondary small-btn" disabled={shown.length === 0} onClick={() => {
          const next = new Set(sel);
          if (allShownPicked) shown.forEach((e) => next.delete(e.id)); else shown.forEach((e) => next.add(e.id));
          update(next);
        }}>{allShownPicked ? "Unselect" : "Select"} all {shown.length} shown</button>
        {sel.size > 0 && <button type="button" className="secondary small-btn" onClick={() => update(new Set())}>Clear</button>}
        <b>{sel.size} selected</b>
        {/* Invisible field that blocks submit while nothing is picked. */}
        <input ref={guard} className="emp-many-guard" tabIndex={-1} aria-hidden value={sel.size ? "ok" : ""} onChange={() => {}} required />
      </div>
      <ul className="emp-many-list">
        {shown.length === 0 && <li className="muted">No employees match these filters.</li>}
        {shown.map((e) => (
          <li key={e.id}>
            <label className="check-label">
              <input type="checkbox" checked={sel.has(e.id)} onChange={(ev) => {
                const next = new Set(sel);
                if (ev.target.checked) next.add(e.id); else next.delete(e.id);
                update(next);
              }} />
              <span>{e.label}{e.status ? <span className="muted"> · {e.status}</span> : null}{e.position ? <span className="muted"> · {e.position}</span> : null}</span>
            </label>
          </li>
        ))}
      </ul>
      {[...sel].map((id) => <input key={id} type="hidden" name="employee_id" value={id} />)}
      {sel.size > 0 && (
        <div className="emp-amounts">
          <div className="emp-amounts-head">
            <b>{fields.map((f) => f.label).join(" and ")} for each selected employee</b>
            <span className="muted">Leave a box empty to use the {fields.map((f) => f.label).join(" / ")} below.</span>
          </div>
          <ul>
            {emps.filter((e) => sel.has(e.id)).map((e) => (
              <li key={e.id}>
                <span className="emp-amounts-name">{e.label}</span>
                {fields.map((f) => {
                  const k = `${f.key}:${e.id}`;
                  return (
                    <input key={f.key} type="number" name={k} min="0.01" step="0.01" className="small" placeholder={f.label}
                      value={amounts[k] ?? ""} onChange={(ev) => change(f.key, e.id, ev.target.value)}
                      aria-label={`${f.label} for ${e.label}`} />
                  );
                })}
                <button type="button" className="link-button" aria-label={`Remove ${e.label}`} onClick={() => {
                  const next = new Set(sel); next.delete(e.id); update(next);
                }}>Remove</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** "Apply to" one employee (search box) or several (checklist with filters). */
export function EmployeePicker({ emps, fields = DEFAULT_FIELDS }: { emps: PickEmp[]; fields?: PerEmpField[] }) {
  const [many, setMany] = useState(false);
  return (
    <div className={`emp-choose${many ? " many" : ""}`}>
      <div className="label-row">
        <span>Employee</span>
        <span className="emp-mode" role="radiogroup" aria-label="Apply to">
          <label><input type="radio" checked={!many} onChange={() => setMany(false)} /> One</label>
          <label><input type="radio" checked={many} onChange={() => setMany(true)} /> Several</label>
        </span>
      </div>
      {many ? <ManyPicker emps={emps} fields={fields} /> : <OnePicker emps={emps} />}
    </div>
  );
}
