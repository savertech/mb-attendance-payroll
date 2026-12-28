import Link from "next/link";
import { loadBoard } from "@/lib/queries";
import { Refresher } from "./refresher";
import { fmtTime, shift12 } from "./format";
import { StatTile } from "./stat-tile";
import type { BoardRow } from "@/lib/board";
import { sql } from "@/lib/db";
import { storeDeviceStatus, type StoreDevice } from "@/lib/device-status";
import { boardLines } from "@/lib/store-board-order";

export const dynamic = "force-dynamic";

// "More Info" lists opened from the top tiles (?list=...).
const LISTS: Record<string, { title: string; match: (r: BoardRow) => boolean }> = {
  on_duty: { title: "On duty now", match: (r) => r.status === "on_duty" },
  late: { title: "Late today", match: (r) => r.lateMinutes > 0 },
  absent: { title: "Absent", match: (r) => r.status === "absent" },
  not_in: { title: "Not in yet", match: (r) => r.status === "late_not_in" },
  out: { title: "Clocked out", match: (r) => r.status === "clocked_out" },
};

export default async function Home({ searchParams }: { searchParams: Promise<{ list?: string }> }) {
  const { list } = await searchParams;
  const picked = list && Object.hasOwn(LISTS, list) ? list : null;
  const now = new Date();
  const { rows, summaries } = await loadBoard(now);
  const total = (k: "onDuty" | "lateNotIn" | "absent" | "lateToday" | "headcount" | "clockedOut") =>
    summaries.reduce((a, s) => a + s[k], 0);
  const names = new Map(summaries.map((s) => [s.id, s.name]));
  const listRows = picked ? rows.filter(LISTS[picked].match).sort((a, b) => ((names.get(a.storeId) ?? "") + a.name).localeCompare((names.get(b.storeId) ?? "") + b.name)) : [];
  // Network (Cloud Server) devices only: the PIN time clock is not a physical device and only "checks in" on a punch.
  const devices = await sql<StoreDevice[]>`select store_id, serial_no, last_seen_at from devices where vendor = 'zkteco'`;
  const deviceStatus = storeDeviceStatus(devices, now);
  const seenLabel = (d: Date | null) =>
    d ? `last seen ${d.toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} ${fmtTime(d)}` : "never seen";
  const late = rows.filter((r) => r.status === "late_not_in" || r.status === "absent" || r.lateMinutes > 0);

  return (
    <>
      <Refresher />
      <div className="head page-head">
        <h1>All stores</h1>
      </div>

      <section className="tiles">
        <StatTile color="purple" icon="people" value={total("headcount")} label="Employees" href="/employees" />
        <StatTile color="green" icon="check" value={total("onDuty")} label="On duty now" href="/?list=on_duty#list" />
        <StatTile color="orange" icon="clock" value={total("lateToday")} label="Late today" href="/?list=late#list" />
        <StatTile color="pink" icon="cross" value={total("absent")} label="Absent" href="/?list=absent#list" />
        <StatTile color="cyan" icon="hourglass" value={total("lateNotIn")} label="Not in yet" href="/?list=not_in#list" />
        <StatTile color="slate" icon="exit" value={total("clockedOut")} label="Clocked out" href="/?list=out#list" />
      </section>

      {picked && (
        <section id="list" className="tile-list">
          <div className="head">
            <h2>{LISTS[picked].title} <span className="muted">({listRows.length})</span></h2>
            <Link href="/" className="muted">Close list ✕</Link>
          </div>
          {listRows.length === 0 ? <p className="muted">No one right now.</p> : (
            <div className="table-wrap">
              <table className="freeze-first">
                <thead><tr><th>Employee</th><th>Store</th><th>Shift</th><th>Time in</th><th>Time out</th><th>Late</th></tr></thead>
                <tbody>
                  {listRows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.name}</td>
                      <td>{names.get(r.storeId)}{r.atStoreId && <span className="chip away"> at {names.get(r.atStoreId) ?? "another store"}</span>}</td>
                      <td>{r.shiftName ? `${r.shiftName} ` : ""}{shift12(r.shiftLabel)}</td>
                      <td>{r.timeIn ? fmtTime(r.timeIn) : "—"}</td>
                      <td>{r.timeOut ? fmtTime(r.timeOut) : "—"}</td>
                      <td>{r.lateMinutes ? `${r.lateMinutes} min ` : r.halfDay ? "" : "—"}{r.halfDay && <span className="chip half">Half day</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {boardLines(summaries).map((line) => (
      <section className="grid board-line" key={line[0].boardRow ?? "rest"}>
        {line.map((s) => (
          <Link key={s.id} href={`/stores/${s.id}`} className="card store-card">
            <div className="card-head">
              {(() => {
                const ds = deviceStatus.get(s.id);
                if (!ds) return <b>{s.name}</b>;
                const title = ds.online
                  ? `Device online (${ds.total === 1 ? "1 device" : `${ds.total} devices`})`
                  : `Device is offline: ${ds.offline.map((o) => `${o.serial}, ${seenLabel(o.lastSeen)}`).join("; ")}`;
                return (
                  <b className="store-name">
                    <span className={`device-light ${ds.online ? "on" : "off"}`} title={title} aria-label={title} role="img" />
                    {s.name}
                  </b>
                );
              })()}
              <span className="muted">{s.area ?? s.code}</span>
            </div>
            {(() => {
              const ds = deviceStatus.get(s.id);
              return ds && !ds.online && (
                <p className="device-offline">
                  Device is offline{ds.total > 1 ? ` (${ds.offline.length} of ${ds.total})` : ""}
                  <span className="muted"> · {seenLabel(ds.offline[0].lastSeen)}</span>
                </p>
              );
            })()}
            <div className="big">{s.onDuty}<small> / {s.headcount - s.dayOff} on duty</small></div>
            {(() => {
              const on = rows.filter((r) => r.storeId === s.id && r.status === "on_duty").sort((a, b) => (a.shiftLabel + a.name).localeCompare(b.shiftLabel + b.name));
              return on.length > 0 ? (
                <ul className="on-duty">
                  {on.map((r) => (
                    <li key={r.id}>
                      <span className="who">{r.name}{r.atStoreId && <span className="chip away"> at {names.get(r.atStoreId) ?? "another store"}</span>}</span>
                      <span className="shift">{r.halfDay && <span className="chip half">Half day</span>}{r.lateMinutes > 0 && <span className="chip warn">late {r.lateMinutes}m</span>}{r.shiftName ? `${r.shiftName} ` : ""}{shift12(r.shiftLabel)}</span>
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
              {s.halfDay > 0 && <span className="chip half">{s.halfDay} half day</span>}
              {s.lateNotIn > 0 && <span className="chip bad">{s.lateNotIn} not in</span>}
              {s.absent > 0 && <span className="chip bad">{s.absent} absent</span>}
              {s.clockedOut > 0 && <span className="chip">{s.clockedOut} out</span>}
            </div>
            <p className="muted staff">{s.headcount} staff total{s.dayOff > 0 ? ` · ${s.dayOff} day off` : ""}</p>
          </Link>
        ))}
      </section>
      ))}

      {late.length > 0 && (
        <section>
          <h2>Late or absent today</h2>
          <div className="table-wrap">
            <table className="freeze-first">
              <thead><tr><th>Employee</th><th>Store</th><th>Shift</th><th>Time in</th><th>Late</th></tr></thead>
              <tbody>
                {late.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{names.get(r.storeId)}</td>
                    <td>{shift12(r.shiftLabel)}</td>
                    <td>{r.timeIn ? fmtTime(r.timeIn) : <span className="chip bad">{r.status === "absent" ? "Absent" : "Not in"}</span>}</td>
                    <td>{r.lateMinutes ? `${r.lateMinutes} min ` : r.halfDay ? "" : "—"}{r.halfDay && <span className="chip half">Half day</span>}</td>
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
