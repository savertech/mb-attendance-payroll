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
  const sp = await searchParams;
  const p = readParams(sp, rules);
  const empId = /^[0-9a-f-]{36}$/i.test(sp.emp ?? "") ? sp.emp! : "";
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

  // Main view: one button per employee with punches; clicking one shows that employee's days.
  const people = [...new Map(list.map((r) => [r.key.split("|")[0], { id: r.key.split("|")[0], name: r.name, employeeNo: r.employeeNo, store: r.store }])).values()]
    .map((x) => ({ ...x, days: list.filter((r) => r.key.startsWith(`${x.id}|`)).length }))
    .sort((a, b) => a.store.localeCompare(b.store) || a.name.localeCompare(b.name));
  const person = people.find((x) => x.id === empId) ?? null;
  const mine = person ? list.filter((r) => r.key.startsWith(`${person.id}|`)).sort((a, b) => a.date.localeCompare(b.date)) : [];

  const { cur, prev } = cutoffs(rules);
  const qs = (o: Partial<Record<string, string>>) => new URLSearchParams({ from: p.from, to: p.to, ...(p.store ? { store: p.store } : {}), ...(empId ? { emp: empId } : {}), ...o }).toString();
  const listQs = (o: Partial<Record<string, string>> = {}) => new URLSearchParams({ from: p.from, to: p.to, ...(p.store ? { store: p.store } : {}), ...o }).toString();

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
        {empId && <input type="hidden" name="emp" value={empId} />}
        <button type="submit">Show</button>
        <Link className="button-secondary" href={`?${qs({ from: cur.start, to: cur.end })}`}>This cutoff</Link>
        <Link className="button-secondary" href={`?${qs({ from: prev.start, to: prev.end })}`}>Previous cutoff</Link>
      </form>
      {tooLong ? <p className="notice error">Choose a range of {MAX_DAYS} days or less.</p> : !person ? (
        <>
          {empId && <p className="notice error">This employee has no punches in the selected dates{p.store ? " and store" : ""}.</p>}
          {people.length === 0 ? <p className="muted">No punches in this range.</p> : (
            <>
              <p className="muted">{people.length} {people.length === 1 ? "employee has" : "employees have"} punches in these dates. Click a name to see their time record.</p>
              <TableSearch key={listQs()} tableId="time-record-names" items="a[data-search]" placeholder="Search employee name or ID" />
              <div className="name-buttons" id="time-record-names">
                {people.map((x) => (
                  <Link key={x.id} className="button-secondary name-button" href={`?${listQs({ emp: x.id })}`} data-search={`${x.name} ${x.employeeNo}`.toLowerCase()}>
                    <b>{x.name}</b> <span className="muted">{x.employeeNo}</span>
                    <span className="muted name-button-sub">{x.store} · {x.days} {x.days === 1 ? "day" : "days"}</span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <div className="toolbar no-print">
            <Link className="button-secondary" href={`?${listQs()}`}>← All employees</Link>
          </div>
          <h2 className="report-title">{person.name} <span className="muted">{person.employeeNo}</span> · {person.store} · {fmtDate(p.from)} – {fmtDate(p.to)}</h2>
          <div className="table-wrap">
            <table className="report" id="time-record">
              <thead>
                <tr><th>Date</th><th>Employee</th><th>Store</th><th>Punches</th><th className="num">Count</th><th>First punch</th><th>Last punch</th></tr>
              </thead>
              <tbody>
                {mine.map((r) => (
                  <tr key={r.key}>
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
