import Link from "next/link";
import { sql } from "@/lib/db";
import { manilaDate, manilaTime } from "@/lib/attendance";
import { hm, MAX_REPORT_DAYS } from "@/lib/reports";
import { onDutyByDay, type PunchRow } from "@/lib/on-duty-report";
import { isDate } from "@/lib/week";
import { fmtTime } from "../../format";
import { PrintButton } from "../../payroll/[id]/payslip/[employeeId]/print-button";
import { cutoffs } from "../undertime-overtime/params";

export const dynamic = "force-dynamic";

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export default async function OnDutyReport({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const now = new Date();
  const today = manilaDate(now);
  const from = isDate(sp.from) ? sp.from : today;
  let to = isDate(sp.to) ? sp.to : from;
  if (to < from) to = from;
  const tooLong = (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000 + 1 > MAX_REPORT_DAYS;
  if (tooLong) to = addDays(from, MAX_REPORT_DAYS - 1);
  const store = /^[0-9a-f-]{36}$/i.test(sp.store ?? "") ? sp.store! : "";

  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`;
  const raw = await sql<{ employee_id: string; name: string; employee_no: string; store: string; punched_at: Date }[]>`
    select p.employee_id, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, p.punched_at
    from punches p join employees e on e.id = p.employee_id join stores s on s.id = e.store_id
    where p.punched_at >= ${manilaTime(from, "00:00")} and p.punched_at < ${manilaTime(to, "00:00", 1)} and p.punched_at <= ${now}
      ${store ? sql`and e.store_id = ${store}` : sql``}`;
  const rows: PunchRow[] = raw.map((r) => ({ employeeId: r.employee_id, name: r.name, employeeNo: r.employee_no, store: r.store, punchedAt: new Date(r.punched_at) }));
  const days = onDutyByDay(rows, now);

  const { cur } = cutoffs();
  const qs = (o: Record<string, string>) => new URLSearchParams({ from, to, store, ...o }).toString();
  const yesterday = addDays(today, -1);
  const storeName = stores.find((s) => s.id === store)?.name ?? "All stores";

  return (
    <>
      <form className="toolbar no-print" key={`${from}|${to}|${store}`}>
        <label>From<input type="date" name="from" defaultValue={from} required /></label>
        <label>To<input type="date" name="to" defaultValue={to} required /></label>
        <label>Store
          <select name="store" defaultValue={store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <button type="submit">Show report</button>
      </form>
      <div className="toolbar no-print">
        <Link className="button-secondary" href={`?${qs({ from: today, to: today })}`}>Today</Link>
        <Link className="button-secondary" href={`?${qs({ from: yesterday, to: yesterday })}`}>Yesterday</Link>
        <Link className="button-secondary" href={`?${qs({ from: cur.start, to: today < cur.end ? today : cur.end })}`}>This cutoff</Link>
        <PrintButton />
      </div>
      <h2 className="report-title">On-Duty Per Day · {storeName} · {from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`}</h2>
      <p className="muted">Everyone who clocked in on each day, from the time clock and device punches. Hours count each in/out pair, so breaks are left out.</p>
      {tooLong && <p className="notice error">Showing the first {MAX_REPORT_DAYS} days only. Pick a shorter range to see the rest.</p>}
      {days.length === 0 && <p className="muted">No one clocked in on {from === to ? "this day" : "these days"}.</p>}
      {days.map((d) => (
        <section key={d.date} className="duty-day">
          <h3>{fmtDate(d.date)} <span className="muted">· {d.entries.length} on duty</span></h3>
          <div className="table-wrap">
            <table className="report">
              <thead><tr><th>Store</th><th>Employee</th><th>Time in</th><th>Time out</th><th className="num">Hours</th></tr></thead>
              <tbody>
                {d.entries.map((e) => (
                  <tr key={e.employeeId}>
                    <td>{e.store}</td>
                    <td><b>{e.name}</b> <span className="muted">{e.employeeNo}</span></td>
                    <td>{fmtTime(e.timeIn)}</td>
                    <td>{e.stillIn ? <span className="chip">Still on duty</span> : e.timeOut && e.punches % 2 === 0 ? fmtTime(e.timeOut) : <span className="chip warn">No time out</span>}</td>
                    <td className="num">{e.workedMinutes ? hm(e.workedMinutes) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}
