"use client";
import { useActionState } from "react";
import { lanPullAction } from "./lan-pull-action";

const dt = (s?: string | null) =>
  s ? new Date(s).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }) : "";

/** "Pull now" form: the app server connects to the device on the local network and imports its log. */
export function LanPull({ recentIps, devices }: { recentIps: string[]; devices: { id: string; label: string }[] }) {
  const [r, action, pending] = useActionState(lanPullAction, null);
  return (
    <div className="stack">
      <form action={action} className="toolbar" key={r ? `${r.ip}|${r.deviceId}|${r.port}` : "new"}>
        <label>Device IP
          <input name="ip" list="zk-lan-ips" defaultValue={r?.ip ?? recentIps[0] ?? ""} placeholder="e.g. 192.168.1.201" required
            pattern="\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}" inputMode="decimal" />
          <datalist id="zk-lan-ips">{recentIps.map((ip) => <option key={ip} value={ip} />)}</datalist>
        </label>
        <label>Port<input name="port" defaultValue={r?.port ?? "4370"} inputMode="numeric" size={6} /></label>
        <label>Comm Key
          <input name="comm_key" type="password" defaultValue={r?.commKey ?? ""} inputMode="numeric" autoComplete="off" size={8} placeholder="none"
            title="Same number as on the device: Menu → Comm. → PC Connection → Comm Key. Leave empty if it is 0." />
        </label>
        <label>Which device (optional)
          <select name="device_id" defaultValue={r?.deviceId ?? ""}>
            <option value="">Not registered</option>
            {devices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        <button type="submit" disabled={pending}>{pending ? "Pulling… (up to a minute)" : "Pull punches now"}</button>
      </form>
      {r && (
        <div className={r.error ? "warnbox" : "notice success"} role="status">
          {r.error ? <>{r.ip && <b>{r.ip}: </b>}{r.error}</> : (
            <>
              <b>{r.device ? `${r.device} (${r.ip})` : r.ip}:</b>{" "}
              {r.received === 0
                ? "the device has no attendance records."
                : <>read {r.received} record{r.received === 1 ? "" : "s"}, {r.inserted} new punch{r.inserted === 1 ? "" : "es"} saved, {r.duplicates} already in the system
                  {r.from && <> · {dt(r.from)} to {dt(r.to)}</>}.</>}
              {!!r.deviceUsers && <> The device has {r.deviceUsers} enrolled user{r.deviceUsers === 1 ? "" : "s"}.</>}
              {!!r.unknownUserIds?.length && (
                <> {r.unknownUserIds.length} device user ID(s) don&apos;t match any employee yet: {r.unknownUserIds.slice(0, 30).join(", ")}
                  {r.unknownUserIds.length > 30 ? "…" : ""}. Their punches are saved and link once you set that Biometric device ID on the employee.</>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
