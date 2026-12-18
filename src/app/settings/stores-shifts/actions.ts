"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";

const PAGE = "/settings/stores-shifts";
const back = (msg: string, err = false): never => redirect(`${PAGE}?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const list = (parts: string[]) => parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

async function checks(fd: FormData) {
  const me = await currentAccount();
  if (!me) redirect("/login");
  if (me.role !== "admin") back("Not deleted: only admins can delete.", true);
  const id = String(fd.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) back("Not deleted: unknown item.", true);
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "DELETE") back("Not deleted: type DELETE in the box to confirm.", true);
  return id;
}

/**
 * Delete a store only when nothing refers to it: no employees (active or not), devices, attendance or payroll.
 * Its local holidays and supervisor access go with it. Otherwise explain what still uses it.
 */
export async function deleteStore(fd: FormData) {
  const id = await checks(fd);
  const [s] = await sql<{ name: string; employees: number; devices: number; days: number; payroll: number }[]>`
    select s.name,
      (select count(*)::int from employees where store_id = s.id) as employees,
      (select count(*)::int from devices where store_id = s.id) as devices,
      (select count(*)::int from attendance_days where store_id = s.id) as days,
      (select count(*)::int from payroll_items where store_id = s.id) as payroll
    from stores s where s.id = ${id}`;
  if (!s) back("Not deleted: store not found.", true);
  const used = [
    s.employees && n(s.employees, "employee"),
    s.devices && n(s.devices, "device"),
    s.days && n(s.days, "attendance day"),
    s.payroll && n(s.payroll, "payslip"),
  ].filter(Boolean) as string[];
  if (used.length) {
    back(`Not deleted: ${s.name} still has ${list(used)}. ${s.employees || s.devices ? "Move them to another store first, or " : ""}set the store to Closed instead.`, true);
  }
  try {
    await sql.begin(async (tx) => {
      await tx`delete from holidays where store_id = ${id}`;
      await tx`delete from stores where id = ${id}`;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23503") back(`Not deleted: ${s.name} is still used by other records. Set it to Closed instead.`, true);
    throw e;
  }
  revalidatePath("/");
  back(`Store ${s.name} deleted.`);
}

/** Delete a shift only when no employee has it as their usual shift and no schedule day uses it. */
export async function deleteShift(fd: FormData) {
  const id = await checks(fd);
  const [s] = await sql<{ name: string; employees: number; days: number }[]>`
    select sh.name,
      (select count(*)::int from employees where shift_id = sh.id) as employees,
      (select count(*)::int from schedule_overrides where shift_id = sh.id) as days
    from shifts sh where sh.id = ${id}`;
  if (!s) back("Not deleted: shift not found.", true);
  const used = [s.employees && `${n(s.employees, "employee")} as their usual shift`, s.days && `${n(s.days, "schedule day")}`].filter(Boolean) as string[];
  if (used.length) back(`Not deleted: ${s.name} is used by ${list(used)}. Change those first, or set the shift to Retired instead.`, true);
  try {
    await sql`delete from shifts where id = ${id}`;
  } catch (e) {
    if ((e as { code?: string }).code === "23503") back(`Not deleted: ${s.name} is still used by other records. Set it to Retired instead.`, true);
    throw e;
  }
  revalidatePath("/");
  back(`Shift ${s.name} deleted.`);
}
