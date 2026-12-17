import { loadCutoffRules } from "@/lib/cutoff-settings";
import Link from "next/link";
import { sql } from "@/lib/db";
import { manilaDate, manilaTime } from "@/lib/attendance";
import { hm, MAX_REPORT_DAYS } from "@/lib/reports";
import { onDutyByDay, type PunchRow } from "@/lib/on-duty-report";
import { isDate } from "@/lib/week";
import { chosenDays, loadShiftOn, workDateOf } from "@/lib/work-day";
import { PrintButton } from "../../payroll/[id]/payslip/[employeeId]/print-button";
import { daysFrom, ensurePunchCorrections } from "@/lib/punch-corrections";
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
  await ensurePunchCorrections();
  const raw = await sql<{ employee_id: string; name: string; employee_no: string; store: string; punched_at: Date; work_date: string | null }[]>`
    select p.employee_id, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, p.punched_at, p.work_date::text
    from punches p join employees e on e.id = p.employee_id join stores s on s.id = e.store_id
    where p.deleted_at is null and p.punched_at >= ${manilaTime(from, "00:00", -1)} and p.punched_at < ${manilaTime(to, "00:00", 2)} and p.punched_at <= ${now}
      ${store ? sql`and e.store_id = ${store}` : sql``}`;
  const rows: PunchRow[] = raw.map((r) => ({ employeeId: r.employee_id, name: r.name, employeeNo: r.employee_no, store: r.store, punchedAt: new Date(r.punched_at) }));
  // A shift that crosses midnight counts on the date it starts, like payroll.
  const punchesBy = new Map<string, Date[]>();
  for (const r of rows) (punchesBy.get(r.employeeId) ?? punchesBy.set(r.employeeId, []).get(r.employeeId)!).push(r.punchedAt);
  const shiftOnFor = await loadShiftOn([...punchesBy.keys()], addDays(from, -2), addDays(to, 2), (id) => punchesBy.get(id) ?? []);
  const shiftOnBy = new Map<string, ReturnType<typeof shiftOnFor>>();
  // Punches moved to another work day on Payroll → Time Record (with their repeat taps) count on that day.
  const rawBy = new Map<string, typeof raw[number][]>();
  for (const r of raw) (rawBy.get(r.employee_id) ?? rawBy.set(r.employee_id, []).get(r.employee_id)!).push(r);
  const chosenBy = new Map<string, Map<number, string>>();
  for (const [id, ps] of punchesBy) chosenBy.set(id, chosenDays(ps, daysFrom(rawBy.get(id) ?? [])));
  const workDate = (r: PunchRow) => chosenBy.get(r.employeeId)?.get(r.punchedAt.getTime()) ?? workDateOf(r.punchedAt, shiftOnBy.get(r.employeeId) ?? shiftOnBy.set(r.employeeId, shiftOnFor(r.employeeId)).get(r.employeeId)!);
  const days = onDutyByDay(rows.filter((r) => { const d = workDate(r); return d >= from && d <= to; }), now, workDate);

  const { cur } = cutoffs(await loadCutoffRules());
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
      <p className="muted">Number of employees who clocked in at each store, per day.</p>
      {tooLong && <p className="notice error">Showing the first {MAX_REPORT_DAYS} days only. Pick a shorter range to see the rest.</p>}
      {days.length === 0 && <p className="muted">No one clocked in on {from === to ? "this day" : "these days"}.</p>}
      {days.map((d) => {
        const counts = new Map<string, number>();
        for (const e of d.entries) counts.set(e.store, (counts.get(e.store) ?? 0) + 1);
        const shownStores = store ? stores.filter((s) => s.id === store) : stores;
        return (
          <section key={d.date} className="duty-day">
            <h3>{fmtDate(d.date)} <span className="muted">· {d.entries.length} on duty</span></h3>
            <div className="table-wrap">
              <table className="report">
                <thead><tr><th>Store</th><th className="num">On duty</th></tr></thead>
                <tbody>
                  {shownStores.map((s) => (
                    <tr key={s.id}><td>{s.name}</td><td className="num">{counts.get(s.name) ?? 0}</td></tr>
                  ))}
                </tbody>
                {shownStores.length > 1 && <tfoot><tr><td>Total</td><td className="num">{d.entries.length}</td></tr></tfoot>}
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
