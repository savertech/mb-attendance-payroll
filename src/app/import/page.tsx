import { ImportForm } from "./import-form";
import { sql } from "@/lib/db";
import { fmtTime } from "../format";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const recent = await sql<{ note: string; n: number; first: Date; last: Date }[]>`
    select note, count(*)::int as n, min(punched_at) as first, max(punched_at) as last
    from punches where source = 'import' and received_at > now() - interval '30 days'
    group by note order by max(received_at) desc limit 20`;
  return (
    <>
      <div className="head"><h1>Import attendance</h1></div>
      <p className="muted">
        Upload the attendance log from a ZKTeco device&apos;s USB download (the <code>attlog.dat</code> file) or an export from ZKTeco
        software (CSV or Excel). Times are read as Philippine time. Records already in the system are skipped, so importing the same
        file twice is safe. Employees are matched by their device user ID (or employee number if no device ID is set).
      </p>
      <ImportForm />
      <h2>Imports in the last 30 days</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>File</th><th className="num">Punches</th><th>Covers</th></tr></thead>
          <tbody>
            {recent.length === 0 && <tr><td colSpan={3} className="muted">No imports yet.</td></tr>}
            {recent.map((r, i) => (
              <tr key={i}>
                <td>{r.note}</td><td className="num">{r.n}</td>
                <td>{new Date(r.first).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" })} {fmtTime(new Date(r.first))} – {new Date(r.last).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" })} {fmtTime(new Date(r.last))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
