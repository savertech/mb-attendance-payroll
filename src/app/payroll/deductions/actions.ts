"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { cutoffLabel, periodFromStart } from "@/lib/deductions";

const UUID = /^[0-9a-f-]{36}$/i;
const PAGE = "/payroll/deductions";

/** Go back to the list the form was on (same cutoff/store filter), with a message. */
function back(fd: FormData, msg: string, error = false): never {
  const raw = String(fd.get("back") ?? "");
  const url = new URL(raw.startsWith(PAGE) ? raw : PAGE, "http://x");
  url.searchParams.set("msg", msg);
  if (error) url.searchParams.set("err", "1"); else url.searchParams.delete("err");
  redirect(url.pathname + url.search);
}

function amountOf(fd: FormData): number | null {
  const n = Number(String(fd.get("amount") ?? "").replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) return null;
  return Math.round(n * 100) / 100;
}

const remarksOf = (fd: FormData) => String(fd.get("remarks") ?? "").trim().slice(0, 300) || null;

/** Is the payroll for this cutoff already finalized? Then its deductions can't change any more. */
async function locked(cutoffStart: string | null): Promise<boolean> {
  if (!cutoffStart) return false;
  const [p] = await sql<{ status: string }[]>`select status from payroll_periods where period_start = ${cutoffStart}::date`;
  return !!p && p.status !== "draft";
}

export async function addDeduction(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  const employeeId = String(fd.get("employee_id") ?? "");
  const typeName = String(fd.get("type") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const amount = amountOf(fd);
  const applies = String(fd.get("applies") ?? "");
  const recurring = fd.get("recurring") === "on";
  const period = periodFromStart(applies);
  if (!UUID.test(employeeId)) back(fd, "Pick an employee.", true);
  if (!typeName) back(fd, "Enter what the deduction is for (for example Cash shortage).", true);
  if (amount === null) back(fd, "Enter an amount greater than zero.", true);
  if (!period) back(fd, "Pick the cutoff it applies to.", true);
  if (!recurring && (await locked(period.start))) {
    back(fd, `Payroll for ${cutoffLabel(period)} is already finalized. Pick a later cutoff, or have an admin reopen that payroll first.`, true);
  }
  const [emp] = await sql<{ name: string }[]>`select first_name || ' ' || last_name as name from employees where id = ${employeeId}`;
  if (!emp) back(fd, "Employee not found.", true);

  await sql.begin(async (tx) => {
    let [t] = await tx<{ id: string }[]>`select id from deduction_types where lower(name) = lower(${typeName})`;
    if (!t) [t] = await tx<{ id: string }[]>`insert into deduction_types (name) values (${typeName}) returning id`;
    await tx`
      insert into employee_deductions (employee_id, deduction_type_id, amount, recurring, cutoff_start, remarks, created_by)
      values (${employeeId}, ${t.id}, ${amount}, ${recurring}, ${period.start}::date, ${remarksOf(fd)}, ${me.id})`;
  });
  revalidatePath(PAGE);
  const when = recurring ? `every cutoff from ${cutoffLabel(period)}` : cutoffLabel(period);
  back(fd, `Added ${typeName} for ${emp.name} (${when}). Recompute that payroll to apply it.`);
}

export async function updateDeduction(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  const id = String(fd.get("id") ?? "");
  const amount = amountOf(fd);
  if (!UUID.test(id)) back(fd, "Deduction not found.", true);
  if (amount === null) back(fd, "Enter an amount greater than zero.", true);
  const [d] = await sql<{ recurring: boolean; cutoff_start: string | null }[]>`
    select recurring, cutoff_start::text from employee_deductions where id = ${id}`;
  if (!d) back(fd, "Deduction not found.", true);
  if (!d.recurring && (await locked(d.cutoff_start))) back(fd, "That cutoff's payroll is finalized, so this deduction can't be changed.", true);
  const typeName = String(fd.get("type") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!typeName) back(fd, "Enter what the deduction is for (for example Cash shortage).", true);
  await sql.begin(async (tx) => {
    let [t] = await tx<{ id: string }[]>`select id from deduction_types where lower(name) = lower(${typeName})`;
    if (!t) [t] = await tx<{ id: string }[]>`insert into deduction_types (name) values (${typeName}) returning id`;
    await tx`update employee_deductions set deduction_type_id = ${t.id}, amount = ${amount}, remarks = ${remarksOf(fd)}, updated_at = now() where id = ${id}`;
  });
  revalidatePath(PAGE);
  back(fd, "Deduction updated. Recompute that payroll to apply it.");
}

/** One-off: delete it. Recurring: stop it (earlier finalized payslips keep showing it). */
export async function removeDeduction(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back(fd, "Deduction not found.", true);
  const [d] = await sql<{ recurring: boolean; cutoff_start: string | null }[]>`
    select recurring, cutoff_start::text from employee_deductions where id = ${id}`;
  if (!d) back(fd, "Deduction not found.", true);
  if (d.recurring) {
    await sql`update employee_deductions set active = false, updated_at = now() where id = ${id}`;
    revalidatePath(PAGE);
    back(fd, "Recurring deduction stopped. It won't be deducted from future payrolls.");
  }
  if (await locked(d.cutoff_start)) back(fd, "That cutoff's payroll is finalized, so this deduction can't be removed.", true);
  await sql`delete from employee_deductions where id = ${id}`;
  revalidatePath(PAGE);
  back(fd, "Deduction removed. Recompute that payroll to apply it.");
}
