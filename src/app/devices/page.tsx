import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fmtTime } from "../format";
import { currentAccount } from "@/lib/accounts";
import { DeleteDevice } from "./delete-button";
import { EditDevice } from "./edit-device";
import { ensurePunchStore } from "@/lib/punch-store-column";
import { unknownAdmsAttempts } from "@/lib/adms";
import { cookies } from "next/headers";
import { LanPull } from "./lan-pull";
import { setupStoreClock } from "./actions";
import { scheduleStores } from "@/lib/accounts";
import { isPrivateLanIp, LAN_IPS_COOKIE } from "@/lib/zk-lan";
import { looksLikeProblem } from "@/lib/notice";

export const dynamic = "force-dynamic";

async function addDevice(formData: FormData) {
  "use server";
  const serial = String(formData.get("serial") ?? "").trim().toUpperCase();
  const storeId = String(formData.get("store_id") ?? "");
  if (!/^[A-Z0-9-]{4,40}$/.test(serial)) redirect("/devices?msg=Enter+the+serial+number+shown+on+the+device");
  await ensurePunchStore(); // saving an existing serial can move it to another store; old punches keep theirs
  await sql`
    insert into devices (store_id, serial_no, vendor, model) values (${storeId}, ${serial}, 'zkteco', null)
    on conflict (serial_no) do update set store_id = excluded.store_id`;
  redirect("/devices?msg=Device+saved");
}

export default async function Devices({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-server";
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`;
  const me = await currentAccount();
  const isAdmin = me?.role === "admin";
  const clockAllowed = me ? await scheduleStores(me) : [];
  const clockStores = clockAllowed ? stores.filter((s) => clockAllowed.includes(s.id)) : stores;
  const devices = await sql<{ id: string; serial_no: string; vendor: string | null; model: string | null; store_id: string; store: string; last_seen_at: Date | null; punches: number }[]>`
    select d.id, d.serial_no, d.vendor, d.model, d.store_id, s.name as store, d.last_seen_at,
           (select count(*)::int from punches p where p.device_id = d.id) as punches
    from devices d join stores s on s.id = d.store_id order by s.name, d.serial_no`;
  const [hostname, port] = host.split(":");
  const attempts = unknownAdmsAttempts();
  const recentIps = ((await cookies()).get(LAN_IPS_COOKIE)?.value ?? "").split(",").filter(isPrivateLanIp);
  const httpsPort = process.env.ADMS_HTTPS_PORT ?? "3443"; // set by scripts/start.mjs; each installed copy has its own
  return (
    <>
      <div className="head"><h1>Devices</h1></div>
      {msg && <p className={`notice ${looksLikeProblem(msg) ? "error" : "success"}`}>{msg}</p>}
      <section className="card stack">
        <h2>Connect a ZKTeco device over the network</h2>
        <p className="muted">
          Register the device here, then on the device go to <b>Menu → Comm. → Cloud Server Setting</b> (called ADMS on some models) and set
          Server Address <code>{hostname}</code>, Server Port <code>{port ?? "443"}</code>{port ? "" : " (HTTPS on)"} and Enable Domain Name if you type a name.
          The device then sends every punch here within seconds and uploads its stored log on first connect.
          {port && httpsPort !== "0" && <> If the device has no HTTPS switch and never shows up here, it only speaks HTTPS: use Server Port <code>{httpsPort}</code> instead.</>}
        </p>
        <form action={addDevice} className="toolbar">
          <label>Serial number<input name="serial" placeholder="e.g. CKJX201060123" required /></label>
          <label>Store<select name="store_id" required>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <button type="submit">Save device</button>
        </form>
      </section>
      <section className="card stack">
        <h2>Device without Cloud Server? Pull its punches over the network</h2>
        <p className="muted">
          If this app runs on a PC in the same store network as the device, enter the device&apos;s IP (on the device: <b>Menu → Comm. →
          Ethernet</b>) (and its Comm Key, if one is set under <b>Menu → Comm. → PC Connection</b>) and press <b>Pull punches now</b>. The whole log is read; punches already in the system are skipped, so pulling
          again is safe. Pick the registered device if it is in the list below, so its punches count for its store. A device at another
          store can&apos;t be reached this way: use <a className="link" href="/import">Import attendance</a> with its USB download.
        </p>
        <LanPull recentIps={recentIps} devices={devices.filter((d) => d.vendor !== "kiosk").map((d) => ({ id: d.id, label: `${d.serial_no} · ${d.store}` }))} />
      </section>
      <section className="card stack">
        <h2>Store time clock</h2>
        <p className="muted">Open this page on the store&apos;s phone or tablet, choose the store and press the button. That device becomes the time clock: staff enter their employee ID and PIN to clock in and out. Then sign out of the admin account on it.</p>
        <form action={setupStoreClock} className="toolbar">
          <label>Store
            <select name="store_id" defaultValue="" required>
              <option value="" disabled>Choose a store</option>
              {clockStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <button type="submit">Use this device as the store time clock</button>
        </form>
      </section>
      <section className="card stack">
        <p className="muted">
          <b>Working at another store:</b> an employee can clock in and out on any store&apos;s device or kiosk. Enroll them on that
          device using the same user number as their <b>Biometric device ID</b> on their employee profile (for example 1006). Their
          hours still count on their own payroll and schedule, and the dashboard shows which store they clocked in at.
        </p>
      </section>
      {attempts.length > 0 && (
        <section className="card stack">
          <h2>Devices trying to connect that are not registered</h2>
          <p className="muted">
            These devices reached this app but their serial number is not in the list below, so their punches are refused.
            If one is yours, save it above using exactly this serial number.
          </p>
          <ul>
            {attempts.map((a) => (
              <li key={a.sn}>
                <b>{a.sn}</b> from {a.ip}, last tried {fmtTime(a.at)} ({a.count} {a.count === 1 ? "try" : "tries"})
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Serial</th><th>Type</th><th>Store</th><th>Last seen</th><th className="num">Punches</th>{isAdmin && <th className="num"><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>
            {devices.length === 0 && <tr><td colSpan={isAdmin ? 6 : 5} className="muted">No devices yet.</td></tr>}
            {devices.map((d) => (
              <tr key={d.serial_no}>
                <td>{d.serial_no}</td>
                <td>{d.vendor === "zkteco" ? "ZKTeco (network)" : d.vendor === "kiosk" ? "Time clock (PIN)" : d.vendor}{d.model && <div className="muted">{d.model}</div>}</td>
                <td>{d.store}</td>
                <td>{d.last_seen_at ? `${new Date(d.last_seen_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} ${fmtTime(new Date(d.last_seen_at))}` : "Never"}</td>
                <td className="num">{d.punches}</td>
                {isAdmin && (
                  <td className="num">
                    <div className="row-actions">
                      <EditDevice device={{ id: d.id, serial: d.serial_no, vendor: d.vendor, model: d.model, storeId: d.store_id }} stores={stores} />
                      <DeleteDevice id={d.id} serial={d.serial_no} punches={d.punches} />
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
