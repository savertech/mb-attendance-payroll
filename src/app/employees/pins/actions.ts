"use server";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { hashPin, isValidPin } from "@/lib/manual-punch";
import { currentAccount } from "@/lib/accounts";

async function signedIn() {
  if (!(await currentAccount())) redirect("/login");
}

/** Back to the tab, keeping the search the person had typed. */
function back(formData: FormData, msg: string, err = false): never {
  const p = new URLSearchParams(String(formData.get("back") ?? ""));
  for (const k of [...p.keys()]) if (!["q", "store", "emp"].includes(k)) p.delete(k);
  p.set("msg", msg);
  if (err) p.set("err", "1");
  redirect(`/employees/pins?${p}`);
}

export async function setPin(formData: FormData) {
  await signedIn();
  const pin = String(formData.get("pin") ?? "");
  const name = String(formData.get("name") ?? "");
  if (!isValidPin(pin)) back(formData, "PIN must be 4-6 digits", true);
  await sql`update employees set pin_hash = ${hashPin(pin)}, pin_failed_count = 0, pin_locked_until = null where id = ${String(formData.get("employee_id"))}`;
  back(formData, `PIN saved for ${name}`);
}

export async function setDeviceId(formData: FormData) {
  await signedIn();
  const employeeId = String(formData.get("employee_id"));
  const name = String(formData.get("name") ?? "");
  const deviceId = String(formData.get("device_user_id") ?? "").trim() || null;
  if (deviceId && !/^[A-Za-z0-9_-]{1,24}$/.test(deviceId)) back(formData, "Device ID can only have letters and numbers", true);
  const [clash] = deviceId
    ? await sql<{ name: string }[]>`select first_name || ' ' || last_name as name from employees where device_user_id = ${deviceId} and id <> ${employeeId}`
    : [];
  if (clash) back(formData, `Device ID ${deviceId} is already used by ${clash.name}`, true);
  await sql`update employees set device_user_id = ${deviceId} where id = ${employeeId}`;
  // Attach punches that arrived before this ID was linked.
  if (deviceId) await sql`update punches set employee_id = ${employeeId} where device_user_id = ${deviceId} and employee_id is null`;
  back(formData, `Device ID saved for ${name}`);
}
