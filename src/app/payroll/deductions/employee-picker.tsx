"use client";
import { useMemo, useRef, useState } from "react";

type Emp = { id: string; label: string };

/** Type-to-search employee box. Submits the chosen employee's id as `name`. */
export function EmployeePicker({ emps, name = "employee_id" }: { emps: Emp[]; name?: string }) {
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Emp | null>(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return emps.filter((e) => words.every((w) => e.label.toLowerCase().includes(w))).slice(0, 50);
  }, [emps, text]);

  const pick = (e: Emp) => {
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
      <input type="hidden" name={name} value={chosen?.id ?? ""} />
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
