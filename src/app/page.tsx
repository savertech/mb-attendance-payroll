import Link from "next/link";
import { loadBoard } from "@/lib/queries";
import { Refresher } from "./refresher";
import { fmtNow, fmtTime } from "./format";

export const dynamic = "force-dynamic";

export default async function Home() {
  const now = new Date();
  const { rows, summaries } = await loadBoard(now);
  const total = (k: "onDuty" | "lateNotIn" | "absent" | "lateToday" | "headcount" | "clockedOut") =>
    summaries.reduce((a, s) => a + s[k], 0);
  const names = new Map(summaries.map((s) => [s.id, s.name]));
  const late = rows.filter((r) => r.status === "late_not_in" || r.status === "absent" || r.lateMinutes > 0);

  return (
    <>
      <Refresher />
      <div className="head page-head">
        <h1>All stores</h1>
        <span className="muted">As of {fmtNow(now)} · refreshes every minute</span>
      </div>

      <section className="kpis">
        <div className="kpi"><span>Employees</span><b>{total("headcount")}</b></div>
        <div className="kpi"><span>On duty now</span><b>{total("onDuty")}</b></div>
        <div className="kpi warn"><span>Late today</span><b>{total("lateToday")}</b></div>
        <div className="kpi bad"><span>Absent</span><b>{total("absent")}</b></div>
        <div className="kpi bad"><span>Not in yet</span><b>{total("lateNotIn")}</b></div>
        <div className="kpi"><span>Clocked out</span><b>{total("clockedOut")}</b></div>
      </section>

      <section className="grid">
        {summaries.map((s) => (
          <Link key={s.id} href={`/stores/${s.id}`} className="card">
            <div className="card-head">
              <b>{s.name}</b>
              <span className="muted">{s.area ?? s.code}</span>
            </div>
            <div className="big">{s.onDuty}<small> / {s.headcount - s.dayOff} on duty</small></div>
            {(() => {
              const on = rows.filter((r) => r.storeId === s.id && r.status === "on_duty").sort((a, b) => (a.shiftLabel + a.name).localeCompare(b.shiftLabel + b.name));
              return on.length > 0 ? (
                <ul className="on-duty">
                  {on.map((r) => (
                    <li key={r.id}>
                      <span className="who">{r.name}{r.atStoreId && <span className="chip away"> at {names.get(r.atStoreId) ?? "another store"}</span>}</span>
                      <span className="shift">{r.lateMinutes > 0 && <span className="chip warn">late {r.lateMinutes}m</span>}{r.shiftName ? `${r.shiftName} ` : ""}{r.shiftLabel}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted none">No one clocked in</p>;
            })()}
            {(() => {
              const visiting = rows.filter((r) => r.atStoreId === s.id && r.status === "on_duty");
              return visiting.length > 0 && (
                <p className="visiting">
                  <b>Visiting:</b> {visiting.map((r) => `${r.name} (${names.get(r.storeId) ?? "other store"})`).join(", ")}
                </p>
              );
            })()}
            <div className="chips">
              {s.lateToday > 0 && <span className="chip warn">{s.lateToday} late</span>}
              {s.lateNotIn > 0 && <span className="chip bad">{s.lateNotIn} not in</span>}
              {s.absent > 0 && <span className="chip bad">{s.absent} absent</span>}
              {s.clockedOut > 0 && <span className="chip">{s.clockedOut} out</span>}
            </div>
            <p className="muted staff">{s.headcount} staff total{s.dayOff > 0 ? ` · ${s.dayOff} day off` : ""}</p>
          </Link>
        ))}
      </section>

      {late.length > 0 && (
        <section>
          <h2>Late or absent today</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Employee</th><th>Store</th><th>Shift</th><th>Time in</th><th>Late</th></tr></thead>
              <tbody>
                {late.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{names.get(r.storeId)}</td>
                    <td>{r.shiftLabel}</td>
                    <td>{r.timeIn ? fmtTime(r.timeIn) : <span className="chip bad">{r.status === "absent" ? "Absent" : "Not in"}</span>}</td>
                    <td>{r.lateMinutes ? `${r.lateMinutes} min` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
