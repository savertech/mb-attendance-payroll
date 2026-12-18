"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { cookies } from "next/headers";
import { currentAccount, scheduleStores } from "@/lib/accounts";
import { createKiosk, KIOSK_COOKIE } from "@/lib/manual-punch";
import { isSecureRequest } from "@/lib/cookie-secure";
import { ensurePunchStore } from "@/lib/punch-store-column";
import { queueCommands, resendCommands } from "@/lib/adms-commands";
import { dismissAdmsAttempt } from "@/lib/adms";

/** Hide an unregistered device's notice. It shows again if the device tries to connect again later. */
export async function dismissUnknownDevice(fd: FormData) {
  const me = await currentAccount();
  if (!me) redirect("/login");
  dismissAdmsAttempt(String(fd.get("sn") ?? ""));
  revalidatePath("/devices");
  redirect("/devices?msg=" + encodeURIComponent("Notice dismissed. It will show again if that device is still trying to connect after 1 minute."));
}

/** Delete a device. Punches it recorded are kept (attendance and payroll use them); they just lose the device link. */
export async function deleteDevice(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role !== "admin") redirect("/devices?msg=" + encodeURIComponent("Only admins can delete devices."));
  const id = String(fd.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect("/devices");
  const serial = await sql.begin(async (tx) => {
    const [d] = await tx<{ serial_no: string }[]>`select serial_no from devices where id = ${id} for update`;
    if (!d) return null;
    await tx`update punches set device_id = null where device_id = ${id}`;
    await tx`delete from devices where id = ${id}`;
    return d.serial_no;
  });
  revalidatePath("/devices");
  redirect("/devices?msg=" + encodeURIComponent(serial ? `Device ${serial} deleted. Its punches were kept.` : "Device not found."));
}

/**
 * Edit a device: move it to another store, rename its serial (network devices only) or set its model.
 * Punches it already recorded keep the store they were made at; only new punches count for the new store.
 */
export async function editDevice(fd: FormData) {
  const back = (m: string): never => redirect("/devices?msg=" + encodeURIComponent(m));
  const me = await currentAccount();
  if (!me || me.role !== "admin") back("Only admins can edit devices.");
  const id = String(fd.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect("/devices");
  const storeId = String(fd.get("store_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(storeId)) back("Not saved: pick a store.");
  const model = String(fd.get("model") ?? "").trim().slice(0, 60) || null;
  const serialIn = fd.get("serial");
  const serial = serialIn == null ? null : String(serialIn).trim().toUpperCase();

  await ensurePunchStore(); // stamp old punches with their store before the device moves
  const result = await sql.begin(async (tx) => {
    const [d] = await tx<{ serial_no: string; vendor: string | null; store_id: string }[]>`
      select serial_no, vendor, store_id from devices where id = ${id} for update`;
    if (!d) return "Not saved: device not found.";
    const [s] = await tx<{ name: string }[]>`select name from stores where id = ${storeId} and active`;
    if (!s) return "Not saved: that store is not active.";
    let newSerial = d.serial_no;
    if (serial != null && d.vendor !== "kiosk" && serial !== d.serial_no) {
      if (!/^[A-Z0-9-]{4,40}$/.test(serial)) return "Not saved: enter the serial number shown on the device.";
      const [taken] = await tx`select 1 from devices where serial_no = ${serial} and id <> ${id}`;
      if (taken) return `Not saved: another device already uses serial ${serial}.`;
      newSerial = serial;
    }
    await tx`update punches p set store_id = ${d.store_id} where p.device_id = ${id} and p.store_id is null`;
    await tx`update devices set store_id = ${storeId}, serial_no = ${newSerial}, model = ${model} where id = ${id}`;
    const moved = d.store_id !== storeId;
    return `Device ${newSerial} saved.${moved ? ` It now belongs to ${s.name}; punches it already recorded stay with their old store.` : ""}`;
  });
  revalidatePath("/devices");
  back(result);
}

/** Make this browser the chosen store's time clock (kiosk), then open /kiosk. */
export async function setupStoreClock(fd: FormData) {
  const me = await currentAccount();
  if (!me) redirect("/login");
  const storeId = String(fd.get("store_id") ?? "");
  const allowed = await scheduleStores(me);
  const [store] = /^[0-9a-f-]{36}$/i.test(storeId) ? await sql<{ id: string }[]>`select id from stores where id = ${storeId} and active` : [];
  if (!store || (allowed && !allowed.includes(storeId))) redirect("/devices?msg=" + encodeURIComponent("Choose a store for the time clock."));
  const value = await createKiosk(storeId);
  (await cookies()).set(KIOSK_COOKIE, value, {
    httpOnly: true, sameSite: "lax", secure: await isSecureRequest(), maxAge: 400 * 24 * 3600, path: "/",
  });
  redirect("/kiosk");
}

/** Ask an ADMS (Cloud Server) device to upload its stored punches for a date range again. Duplicates are skipped. */
export async function resendPunches(fd: FormData) {
  const back = (m: string): never => redirect("/devices?msg=" + encodeURIComponent(m));
  const me = await currentAccount();
  if (!me || me.role !== "admin") back("Only admins can ask a device to re-send punches.");
  const id = String(fd.get("device_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) back("Pick a device.");
  const fromStr = String(fd.get("from") ?? ""), toStr = String(fd.get("to") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromStr) || !/^\d{4}-\d{2}-\d{2}$/.test(toStr)) back("Pick the first and last day.");
  const from = new Date(`${fromStr}T00:00:00+08:00`), to = new Date(`${toStr}T23:59:59+08:00`);
  if (isNaN(from.getTime()) || isNaN(to.getTime()) || from > to) back("The first day must be on or before the last day.");
  const [d] = await sql<{ serial_no: string; vendor: string | null }[]>`select serial_no, vendor from devices where id = ${id}`;
  if (!d || d.vendor !== "zkteco") back("That device is not a network (Cloud Server) device.");
  await queueCommands(id, resendCommands(from, to));
  revalidatePath("/devices");
  back(`Asked device ${d.serial_no} to re-send its punches from ${fromStr} to ${toStr}. It picks this up within a minute while it is online; refresh this page to see the Punches count go up. Punches already in the system are skipped.`);
}
