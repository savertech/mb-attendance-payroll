import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { fmtNow, fmtTime } from "../format";
import { currentAccount } from "@/lib/accounts";
import { DeleteDevice } from "./delete-button";
import { EditDevice } from "./edit-device";
import { ensurePunchStore } from "@/lib/punch-store-column";
import { unknownAdmsAttempts } from "@/lib/adms";
import { cookies } from "next/headers";
import { LanPull } from "./lan-pull";
import { dismissUnknownDevice, resendPunches, setupStoreClock } from "./actions";
import { AUTO_DAYS, AUTO_EVERY_MS, OFFLINE_GAP_MS, recentCommands, recentTraffic, manilaStamp, type CommandRow } from "@/lib/adms-commands";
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
  const network = devices.filter((d) => d.vendor === "zkteco");
  const commands: Record<string, CommandRow[]> = {};
  for (const d of network) commands[d.id] = await recentCommands(d.id, 4);
  const traffic = isAdmin ? await recentTraffic(40) : [];
  const today = manilaStamp(new Date()).slice(0, 10);
  const monthAgo = manilaStamp(new Date(Date.now() - 30 * 86400_000)).slice(0, 10);
  const when = (t: Date) => fmtNow(new Date(t));
  const cmdState = (c: CommandRow) =>
    c.done_at ? `device answered ${c.return_code === "0" ? "OK" : `code ${c.return_code}`} at ${when(c.done_at)}`
    : c.sent_at ? `sent to the device at ${when(c.sent_at)}, waiting for its answer`
    : "waiting for the device to come online";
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
      {isAdmin && network.length > 0 && (
        <section className="card stack">
          <h2>Punches made before the device was connected? Ask it to send them again</h2>
          <p className="muted">
            A network device keeps every punch in its memory, even ones made while it had no internet. Pick the device and the days to
            recover, then press the button. The next time the device checks in (within a minute while online) it uploads those punches
            again. Punches already in the system are skipped, so this is safe to repeat. Check that the device&apos;s date and time were
            right on those days (<b>Menu → System → Date Time</b>). If the Punches count does not go up after a few minutes, use{" "}
            <a className="link" href="/import">Import attendance</a> with a USB download from the device instead.
          </p>
          <p className="muted">
            <b>Automatic catch-up:</b> the app also does this by itself. Every {AUTO_EVERY_MS / 3600_000} hours it asks each network device
            for its last {AUTO_DAYS} days of punches, and when a device comes back after being offline (no internet or no power) for more
            than {OFFLINE_GAP_MS / 60_000} minutes it asks for everything since it went quiet. You only need the button for older days.
          </p>
          <form action={resendPunches} className="toolbar">
            <label>Device
              <select name="device_id" required>
                {network.map((d) => <option key={d.id} value={d.id}>{d.serial_no} · {d.store}</option>)}
              </select>
            </label>
            <label>From<input type="date" name="from" defaultValue={monthAgo} max={today} required /></label>
            <label>To<input type="date" name="to" defaultValue={today} required /></label>
            <button type="submit">Ask device to re-send punches</button>
          </form>
          {network.some((d) => commands[d.id].length > 0) && (
            <ul>
              {network.flatMap((d) => commands[d.id].map((c) => (
                <li key={c.id}>
                  <b>{d.serial_no}</b>: {c.command.startsWith("DATA QUERY") ? (c.auto ? "automatic catch-up" : "re-send punches") : c.command === "CHECK" ? "re-check its log" : c.command}
                  {" "}(asked {when(c.created_at)}), {cmdState(c)}
                </li>
              )))}
            </ul>
          )}
        </section>
      )}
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
            If one is yours, save it above using exactly this serial number. Dismiss hides a notice; it comes back if that device
            is still trying to connect 1 minute later.
          </p>
          <ul>
            {attempts.map((a) => (
              <li key={a.sn}>
                <form action={dismissUnknownDevice} className="inline">
                  <span><b>{a.sn}</b> from {a.ip}, last tried {fmtTime(a.at)} ({a.count} {a.count === 1 ? "try" : "tries"})</span>{" "}
                  <input type="hidden" name="sn" value={a.sn} />
                  <button type="submit" className="secondary small-btn" aria-label={`Dismiss ${a.sn}`}>Dismiss</button>
                </form>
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
      {isAdmin && traffic.length > 0 && (
        <details className="card">
          <summary>Recent messages from network devices (for troubleshooting)</summary>
          <div className="table-wrap">
            <table>
              <thead><tr><th>When</th><th>Serial</th><th>Request</th><th>Sent</th><th>Our answer</th></tr></thead>
              <tbody>
                {traffic.map((t, i) => (
                  <tr key={i}>
                    <td>{when(t.at)}</td>
                    <td>{t.serial_no ?? "—"}</td>
                    <td style={{ wordBreak: "break-all" }}><code>{t.method} {t.path}</code></td>
                    <td><code style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{t.body ? t.body.slice(0, 200) : ""}</code></td>
                    <td><code style={{ whiteSpace: "pre-wrap" }}>{t.reply?.slice(0, 120)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}
