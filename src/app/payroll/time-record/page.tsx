import Link from "next/link";
import { sql } from "@/lib/db";
import { dropRepeatPunches, manilaDate, manilaTime, REPEAT_PUNCH_MINUTES } from "@/lib/attendance";
import { loadCutoffRules } from "@/lib/cutoff-settings";
import { TableSearch } from "../../table-search";
import { fmtTime } from "../../format";
import { cutoffs, readParams } from "../../reports/undertime-overtime/params";

export const dynamic = "force-dynamic";

const MAX_DAYS = 62;
const SOURCE: Record<string, string> = { kiosk: "kiosk", manual: "added by staff", import: "USB import" };
const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

type PunchRow = { employee_id: string; name: string; employee_no: string; store: string; punched_at: Date; source: string; device_store: string | null };
type DayRow = {
  key: string; date: string; name: string; employeeNo: string; store: string;
  punches: { at: Date; source: string; place: string | null }[]; repeats: number;
};

/** Payroll → Time Record: every punch per employee per day, middle punches included, repeats within 3 minutes hidden. */
export default async function TimeRecord({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const rules = await loadCutoffRules();
  const p = readParams(await searchParams, rules);
  const days = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000) + 1;
  const tooLong = days > MAX_DAYS;
  const stores = await sql<{ id: string; name: string }[]>`select id::text, name from stores where active order by name`;
  const rows = tooLong ? [] : await sql<PunchRow[]>`
    select p.employee_id::text, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store,
           p.punched_at, p.source, ds.name as device_store
    from punches p
    join employees e on e.id = p.employee_id join stores s on s.id = e.store_id
    left join devices d on d.id = p.device_id left join stores ds on ds.id = d.store_id
    where p.punched_at >= ${manilaTime(p.from, "00:00")} and p.punched_at < ${manilaTime(p.to, "00:00", 1)}
      ${p.store ? sql`and e.store_id = ${p.store}::uuid` : sql``}
    order by p.punched_at`;

  // Group by employee and Manila date, then leave out repeats the same way payroll does.
  const groups = new Map<string, PunchRow[]>();
  for (const r of rows) {
    const k = `${r.employee_id}|${manilaDate(new Date(r.punched_at))}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  const list: DayRow[] = [...groups.entries()].map(([key, ps]) => {
    const kept = new Set(dropRepeatPunches(ps.map((x) => new Date(x.punched_at))).map((x) => x.getTime()));
    const shown = ps.filter((x) => kept.delete(new Date(x.punched_at).getTime()));
    return {
      key, date: key.split("|")[1], name: ps[0].name, employeeNo: ps[0].employee_no, store: ps[0].store,
      punches: shown.map((x) => ({ at: new Date(x.punched_at), source: x.source, place: x.device_store && x.device_store !== x.store ? x.device_store : null })),
      repeats: ps.length - shown.length,
    };
  }).sort((a, b) => b.date.localeCompare(a.date) || a.store.localeCompare(b.store) || a.name.localeCompare(b.name));

  const { cur, prev } = cutoffs(rules);
  const qs = (o: Partial<Record<string, string>>) => new URLSearchParams({ from: p.from, to: p.to, ...(p.store ? { store: p.store } : {}), ...o }).toString();

  return (
    <>
      <p className="muted">
        Every punch from the biometric devices (and the kiosk or staff entries), including the punches in the middle of a shift.
        Punches {REPEAT_PUNCH_MINUTES} minutes or less after the one before are treated as repeat taps and not shown.
        Payroll uses only the first punch as time in and the last punch as time out.
      </p>
      <form className="toolbar no-print" key={`${p.from}|${p.to}|${p.store}`}>
        <label>From<input type="date" name="from" defaultValue={p.from} required /></label>
        <label>To<input type="date" name="to" defaultValue={p.to} required /></label>
        <label>Store
          <select name="store" defaultValue={p.store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <button type="submit">Show</button>
        <Link className="button-secondary" href={`?${qs({ from: cur.start, to: cur.end })}`}>This cutoff</Link>
        <Link className="button-secondary" href={`?${qs({ from: prev.start, to: prev.end })}`}>Previous cutoff</Link>
      </form>
      {tooLong ? <p className="notice error">Choose a range of {MAX_DAYS} days or less.</p> : (
        <>
          {list.length > 0 && <TableSearch key={qs({})} tableId="time-record" placeholder="Search employee name or ID" />}
          <div className="table-wrap">
            <table className="report" id="time-record">
              <thead>
                <tr><th>Date</th><th>Employee</th><th>Store</th><th>Punches</th><th className="num">Count</th><th>First punch</th><th>Last punch</th></tr>
              </thead>
              <tbody>
                {list.length === 0 && <tr><td colSpan={7} className="muted">No punches in this range.</td></tr>}
                {list.map((r) => (
                  <tr key={r.key} data-search={`${r.name} ${r.employeeNo}`.toLowerCase()}>
                    <td>{fmtDate(r.date)}</td>
                    <td>{r.name} <span className="muted">{r.employeeNo}</span></td>
                    <td>{r.store}</td>
                    <td>
                      {r.punches.map((x, i) => (
                        <span key={i}>
                          {i > 0 && ", "}
                          {fmtTime(x.at)}
                          {(SOURCE[x.source] || x.place) && <span className="muted"> ({[SOURCE[x.source], x.place && `at ${x.place}`].filter(Boolean).join(", ")})</span>}
                        </span>
                      ))}
                      {r.repeats > 0 && <div className="muted">{r.repeats} repeat {r.repeats === 1 ? "tap" : "taps"} not shown</div>}
                    </td>
                    <td className="num">{r.punches.length}</td>
                    <td>{fmtTime(r.punches[0].at)}</td>
                    <td>{r.punches.length > 1 ? fmtTime(r.punches[r.punches.length - 1].at) : <span className="muted">Only one punch</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
