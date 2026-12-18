"use client";
import { useEffect, useMemo, useState } from "react";

export interface PinRow { id: string; name: string; employee_no: string; store_id: string; store: string; employment_status: string | null; device_user_id: string | null; has_pin: boolean }

/** Employee PINs and device IDs with a live search (name, ID, store, employment status). Filters are kept in the URL so a Save comes back to the same list. */
export function PinsTable({ rows, stores, statuses, initial, setDeviceId, setPin }: {
  rows: PinRow[];
  stores: { id: string; name: string }[];
  statuses: string[];
  initial: { q: string; store: string; emp: string };
  setDeviceId: (fd: FormData) => Promise<void>;
  setPin: (fd: FormData) => Promise<void>;
}) {
  const [q, setQ] = useState(initial.q);
  const [store, setStore] = useState(initial.store);
  const [emp, setEmp] = useState(initial.emp);
  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (store) p.set("store", store);
    if (emp) p.set("emp", emp);
    return p.toString();
  }, [q, store, emp]);
  useEffect(() => {
    window.history.replaceState(window.history.state, "", `/employees/pins${query ? `?${query}` : ""}`);
  }, [query]);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => {
      if (store && r.store_id !== store) return false;
      if (emp === "none" ? r.employment_status : emp && r.employment_status !== emp) return false;
      const hay = `${r.name} ${r.employee_no} ${r.store} ${r.employment_status ?? ""} ${r.device_user_id ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [rows, q, store, emp]);

  return (
    <>
      <div className="toolbar">
        <label>Search<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ID, store, status" autoFocus /></label>
        <label>Store
          <select value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Employment
          <select value={emp} onChange={(e) => setEmp(e.target.value)}>
            <option value="">All</option>
            {statuses.map((x) => <option key={x} value={x}>{x}</option>)}
            <option value="none">Not set</option>
          </select>
        </label>
        {(q || store || emp) && <button type="button" className="secondary" onClick={() => { setQ(""); setStore(""); setEmp(""); }}>Clear</button>}
        <span className="muted">{shown.length} of {rows.length} shown</span>
      </div>
      <div className="table-wrap">
        <table className="freeze-first">
          <thead><tr><th>Employee</th><th>ID</th><th>Store</th><th>Employment</th><th>Device ID</th><th>PIN</th><th>Set new PIN</th></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={7} className="muted">No employees match.</td></tr>}
            {shown.map((e) => (
              <tr key={e.id}>
                <td>{e.name}</td><td>{e.employee_no}</td><td>{e.store}</td>
                <td>{e.employment_status ?? <span className="muted">Not set</span>}</td>
                <td>
                  <form action={setDeviceId} className="inline">
                    <input type="hidden" name="employee_id" value={e.id} /><input type="hidden" name="name" value={e.name} /><input type="hidden" name="back" value={query} />
                    <input name="device_user_id" defaultValue={e.device_user_id ?? ""} className="small" aria-label={`Device ID for ${e.name}`} />
                    <button type="submit" className="secondary">Save</button>
                  </form>
                </td>
                <td>{e.has_pin ? <span className="chip p-approved">Set</span> : <span className="chip p-draft">Not set</span>}</td>
                <td>
                  <form action={setPin} className="inline">
                    <input type="hidden" name="employee_id" value={e.id} /><input type="hidden" name="name" value={e.name} /><input type="hidden" name="back" value={query} />
                    <input name="pin" inputMode="numeric" pattern="\d{4,6}" placeholder="4-6 digits" className="small" required aria-label={`New PIN for ${e.name}`} />
                    <button type="submit" className="secondary">Save</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
