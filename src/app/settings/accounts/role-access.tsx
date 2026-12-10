"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Row = { key: string; label: string; hint: string; value: "allow" | "deny" | null; roleDefault: boolean };
/** A row with an arrow that opens its own Allow / Deny rows (e.g. Payroll and its sub-tabs); it has no ticks itself. */
type Group = { group: string; label: string; hint?: string; children: Row[] };

/** Account dropdown: picking one reloads the page with that account's ticks. */
export function AccountPicker({ accounts, selected, anchor = "role-access" }: { accounts: { id: string; label: string }[]; selected: string; anchor?: string }) {
  const router = useRouter();
  return (
    <label>Account
      <select value={selected} onChange={(e) => router.push(`/settings/accounts?access=${e.target.value}#${anchor}`, { scroll: false })}>
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
    </label>
  );
}

/** Permission (or Menu) / Allow / Deny table. Allow and Deny are tick boxes, but only one can be ticked per row. */
export function AccessTable({ rows, roleName, first = "Permission", prefix = "perm" }: { rows: (Row | Group)[]; roleName: string; first?: string; prefix?: string }) {
  const flat = rows.flatMap((r) => ("group" in r ? r.children : [r]));
  const [values, setValues] = useState<Record<string, "allow" | "deny" | null>>(() => Object.fromEntries(flat.map((r) => [r.key, r.value])));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (key: string, v: "allow" | "deny") => setValues((s) => ({ ...s, [key]: s[key] === v ? null : v }));
  const line = (r: Row, sub = false, hidden = false) => (
    <tr key={r.key} className={sub ? "access-sub" : undefined} hidden={hidden}>
      <td>
        {r.label}
        <div className="small-note muted">
          {r.hint}{r.hint && " "}{values[r.key] === null && `Nothing ticked: ${roleName} default (${r.roleDefault ? "allowed" : "not allowed"}).`}
        </div>
        <input type="hidden" name={`${prefix}:${r.key}`} value={values[r.key] ?? ""} />
      </td>
      <td className="check"><input type="checkbox" checked={values[r.key] === "allow"} onChange={() => toggle(r.key, "allow")} aria-label={`Allow ${r.label}`} /></td>
      <td className="check"><input type="checkbox" checked={values[r.key] === "deny"} onChange={() => toggle(r.key, "deny")} aria-label={`Deny ${r.label}`} /></td>
    </tr>
  );
  const allowedCount = (g: Group) => g.children.filter((c) => (values[c.key] === null ? c.roleDefault : values[c.key] === "allow")).length;
  return (
    <div className="table-wrap">
      <table className="access-table">
        <thead><tr><th>{first}</th><th className="check">Allow</th><th className="check">Deny</th></tr></thead>
        <tbody>
          {rows.flatMap((r) => {
            if (!("group" in r)) return [line(r)];
            const isOpen = !!open[r.group];
            return [
              <tr key={`g:${r.group}`} className="access-group">
                <td colSpan={3}>
                  <button type="button" className="access-toggle" aria-expanded={isOpen} onClick={() => setOpen((s) => ({ ...s, [r.group]: !isOpen }))}>
                    <span className="access-arrow" aria-hidden="true">{isOpen ? "▾" : "▸"}</span> {r.label}
                  </button>
                  <div className="small-note muted">
                    {r.hint}{r.hint && " "}{allowedCount(r)} of {r.children.length} allowed.{!isOpen && " Click the arrow to set each one."}
                  </div>
                </td>
              </tr>,
              ...r.children.map((c) => line(c, true, !isOpen)),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
