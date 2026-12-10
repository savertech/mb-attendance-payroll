import Link from "next/link";
import { notFound } from "next/navigation";
import { loadBoard } from "@/lib/queries";
import { sql } from "@/lib/db";
import { Refresher } from "../../refresher";
import { fmtNow, fmtTime, STATUS_LABEL } from "../../format";

export const dynamic = "force-dynamic";

const ORDER = { on_duty: 0, late_not_in: 1, absent: 2, scheduled: 3, clocked_out: 4, day_off: 5 } as const;

export default async function StorePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const now = new Date();
  const { rows, summaries } = await loadBoard(now, id);
  const store = summaries[0];
  if (!store) notFound();
  const storeNames = new Map((await sql<{ id: string; name: string }[]>`select id, name from stores`).map((s) => [s.id, s.name]));
  rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));

  return (
    <>
      <Refresher />
      <Link href="/" className="muted">← All stores</Link>
      <div className="head">
        <h1>{store.name}</h1>
        <span className="muted">{store.area} · As of {fmtNow(now)}</span>
        <Link href={`/payroll/manual-entry?store=${id}`} className="link">Manual time entry and time clock →</Link>
      </div>
      <section className="kpis">
        <div className="kpi"><span>On duty</span><b>{store.onDuty}</b></div>
        <div className="kpi warn"><span>Late today</span><b>{store.lateToday}</b></div>
        <div className="kpi bad"><span>Not in yet</span><b>{store.lateNotIn}</b></div>
        <div className="kpi bad"><span>Absent</span><b>{store.absent}</b></div>
        <div className="kpi"><span>Day off</span><b>{store.dayOff}</b></div>
      </section>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Employee</th><th>Status</th><th>Shift</th><th>Time in</th><th>Time out</th><th>Late</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}{r.atStoreId && <span className="chip away">at {storeNames.get(r.atStoreId) ?? "another store"}</span>}</td>
                <td><span className={`chip s-${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
                <td>{r.shiftLabel}</td>
                <td>{fmtTime(r.timeIn)}</td>
                <td>{fmtTime(r.timeOut)}</td>
                <td>{r.lateMinutes ? `${r.lateMinutes} min` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
