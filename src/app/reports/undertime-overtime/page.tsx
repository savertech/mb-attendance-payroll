import { loadCutoffRules } from "@/lib/cutoff-settings";
import Link from "next/link";
import { sql } from "@/lib/db";
import { hm, undertimeOvertime, type UtOtRow } from "@/lib/reports";
import { fmtTime } from "../../format";
import { PrintButton } from "../../payroll/[id]/payslip/[employeeId]/print-button";
import { cutoffs, readParams } from "./params";

export const dynamic = "force-dynamic";

const OT_LABEL = { approved: "Approved", pending: "Pending", rejected: "Rejected" } as const;
const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export default async function UtOtReport({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const rules = await loadCutoffRules();
  const p = readParams(await searchParams, rules);
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`;
  let rows: UtOtRow[] = [];
  let error = "";
  try {
    rows = await undertimeOvertime(p.from, p.to, p.store || undefined);
  } catch (e) {
    error = e instanceof Error ? e.message : "Could not build the report.";
  }
  const shown = p.all ? rows : rows.filter((r) => r.undertimeMinutes || r.otMinutes || r.lateMinutes);
  const sum = (k: keyof UtOtRow) => shown.reduce((a, r) => a + (r[k] as number), 0);
  const { cur, prev } = cutoffs(rules);
  const qs = (o: Partial<Record<string, string>>) => new URLSearchParams({ from: p.from, to: p.to, store: p.store, all: p.all ? "1" : "", ...o }).toString();
  const storeName = stores.find((s) => s.id === p.store)?.name ?? "All stores";

  return (
    <>
      <form className="toolbar no-print" key={`${p.from}|${p.to}|${p.store}|${p.all}`}>
        <label>From<input type="date" name="from" defaultValue={p.from} required /></label>
        <label>To<input type="date" name="to" defaultValue={p.to} required /></label>
        <label>Store
          <select name="store" defaultValue={p.store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" name="all" value="1" defaultChecked={p.all} />Include employees with none</label>
        <button type="submit">Show report</button>
      </form>
      <div className="toolbar no-print">
        <Link className="button-secondary" href={`?${qs({ from: cur.start, to: cur.end })}`}>This cutoff</Link>
        <Link className="button-secondary" href={`?${qs({ from: prev.start, to: prev.end })}`}>Previous cutoff</Link>
        <a className="button-secondary" href={`/reports/undertime-overtime/csv?${qs({})}`}>Download Excel (CSV)</a>
        <PrintButton />
      </div>
      <h2 className="report-title">Undertime Overtime Summary · {storeName} · {fmtDate(p.from)} – {fmtDate(p.to)}</h2>
      <p className="muted">
        Hours shown as h:mm. Overtime counts time worked past the scheduled shift end (at least the store&apos;s minimum).
        Only approved overtime is paid; pending items are waiting on the <Link className="link no-print" href="/payroll/overtime">Payroll → Overtime</Link> page.
        Late is shown for reference; undertime is leaving before the shift ends.
      </p>
      {error ? <p className="notice error">{error}</p> : (
        <>
          <section className="kpis">
            <div className="kpi"><span>Late</span><b>{hm(sum("lateMinutes"))}</b></div>
            <div className="kpi warn"><span>Undertime</span><b>{hm(sum("undertimeMinutes"))}</b></div>
            <div className="kpi"><span>Overtime worked</span><b>{hm(sum("otMinutes"))}</b></div>
            <div className="kpi"><span>OT approved</span><b>{hm(sum("otApprovedMinutes"))}</b></div>
            <div className="kpi bad"><span>OT pending</span><b>{hm(sum("otPendingMinutes"))}</b></div>
          </section>
          <div className="table-wrap">
            <table className="report freeze-first">
              <thead>
                <tr>
                  <th>Employee</th><th>Store</th><th className="num">Days worked</th><th className="num">Late</th><th className="num">Undertime</th>
                  <th className="num">OT worked</th><th className="num">OT approved</th><th className="num">OT pending</th><th className="num">OT rejected</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={9} className="muted">No undertime or overtime in this range.</td></tr>}
                {shown.map((r) => (
                  <tr key={r.employeeId}>
                    <td>
                      {r.days.length > 0 ? (
                        <details>
                          <summary><b>{r.name}</b> <span className="muted">{r.employeeNo}</span></summary>
                          <table className="days-detail">
                            <thead><tr><th>Date</th><th>Shift</th><th>In</th><th>Out</th><th className="num">Late</th><th className="num">UT</th><th className="num">OT</th><th>OT status</th></tr></thead>
                            <tbody>
                              {r.days.map((d) => (
                                <tr key={d.date}>
                                  <td>{fmtDate(d.date)}</td><td>{d.shift}</td><td>{fmtTime(d.timeIn)}</td><td>{fmtTime(d.timeOut)}</td>
                                  <td className="num">{hm(d.lateMinutes)}</td><td className="num">{hm(d.undertimeMinutes)}</td><td className="num">{hm(d.otMinutes)}</td>
                                  <td>{d.otStatus ? <span className={`chip p-${d.otStatus}`}>{OT_LABEL[d.otStatus]}{d.otStatus === "approved" && d.otApprovedMinutes < d.otMinutes ? ` ${hm(d.otApprovedMinutes)}` : ""}</span> : "—"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </details>
                      ) : <><b>{r.name}</b> <span className="muted">{r.employeeNo}</span></>}
                    </td>
                    <td>{r.store}</td>
                    <td className="num">{r.daysWorked}</td>
                    <td className="num">{hm(r.lateMinutes)}</td>
                    <td className="num">{hm(r.undertimeMinutes)}</td>
                    <td className="num">{hm(r.otMinutes)}</td>
                    <td className="num">{hm(r.otApprovedMinutes)}</td>
                    <td className="num">{hm(r.otPendingMinutes)}</td>
                    <td className="num">{hm(r.otRejectedMinutes)}</td>
                  </tr>
                ))}
              </tbody>
              {shown.length > 0 && (
                <tfoot>
                  <tr>
                    <td>Total ({shown.length} employees)</td><td></td><td className="num">{sum("daysWorked")}</td>
                    <td className="num">{hm(sum("lateMinutes"))}</td><td className="num">{hm(sum("undertimeMinutes"))}</td><td className="num">{hm(sum("otMinutes"))}</td>
                    <td className="num">{hm(sum("otApprovedMinutes"))}</td><td className="num">{hm(sum("otPendingMinutes"))}</td><td className="num">{hm(sum("otRejectedMinutes"))}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      )}
    </>
  );
}
