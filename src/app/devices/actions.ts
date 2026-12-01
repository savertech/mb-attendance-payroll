"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";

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
