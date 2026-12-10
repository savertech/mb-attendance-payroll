"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Row = { key: string; label: string; hint: string; value: "allow" | "deny" | null; roleDefault: boolean };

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
export function AccessTable({ rows, roleName, first = "Permission", prefix = "perm" }: { rows: Row[]; roleName: string; first?: string; prefix?: string }) {
  const [values, setValues] = useState<Record<string, "allow" | "deny" | null>>(() => Object.fromEntries(rows.map((r) => [r.key, r.value])));
  const toggle = (key: string, v: "allow" | "deny") => setValues((s) => ({ ...s, [key]: s[key] === v ? null : v }));
  return (
    <div className="table-wrap">
      <table className="access-table">
        <thead><tr><th>{first}</th><th className="check">Allow</th><th className="check">Deny</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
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
          ))}
        </tbody>
      </table>
    </div>
  );
}
