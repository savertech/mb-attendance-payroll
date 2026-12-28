"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { currentCutoff, cutoffByStart, cutoffLabel } from "@/lib/deductions";
import { manilaDate } from "@/lib/attendance";
import { loadCutoffRules, loadPayrollCutoffs } from "@/lib/cutoff-settings";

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

function amountOf(fd: FormData, key = "amount"): number | null {
  const n = Number(String(fd.get(key) ?? "").replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) return null;
  return Math.round(n * 100) / 100;
}

/** The chosen deduction type's name, or null if none/unknown. Types are managed under Settings → Deduction Type. */
async function typeNameOf(fd: FormData): Promise<string | null> {
  const id = String(fd.get("type_id") ?? "");
  if (!UUID.test(id)) return null;
  const [t] = await sql<{ name: string }[]>`select name from deduction_types where id = ${id}`;
  return t?.name ?? null;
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
  const ids = [...new Set(fd.getAll("employee_id").map(String).filter((x) => UUID.test(x)))];
  const typeName = await typeNameOf(fd);
  const amount = amountOf(fd);
  const applies = String(fd.get("applies") ?? "");
  const recurring = fd.get("recurring") === "on";
  const period = cutoffByStart(applies, await loadCutoffRules(), await loadPayrollCutoffs());
  if (ids.length === 0) back(fd, "Pick at least one employee.", true);
  if (!typeName) back(fd, "Pick a deduction type. You can add types under Settings → Deduction Type.", true);
  // Each employee can have their own amount (Several mode); an empty box uses the main Amount.
  const own = (id: string) => (String(fd.get(`amt:${id}`) ?? "").trim() === "" ? null : amountOf(fd, `amt:${id}`));
  const bad = ids.filter((id) => String(fd.get(`amt:${id}`) ?? "").trim() !== "" && own(id) === null);
  if (bad.length) back(fd, `Not added: ${bad.length === 1 ? "one amount is" : `${bad.length} amounts are`} not a number greater than zero.`, true);
  const missing = ids.filter((id) => own(id) === null && amount === null);
  if (missing.length) {
    const names = await sql<{ name: string }[]>`select first_name || ' ' || last_name as name from employees where id = any(${missing}::uuid[]) order by last_name`;
    back(fd, missing.length === ids.length
      ? "Not added: enter an amount greater than zero."
      : `Not added: no amount for ${names.length <= 3 ? names.map((n) => n.name).join(", ") : `${names.length} employees`}. Type their amount or fill in the Amount box.`, true);
  }
  if (!period) back(fd, "Pick the cutoff it applies to.", true);
  // Role Access "Change Deduction Cutoff": without it, only the current cutoff (checked here, not just in the form).
  if (!(await can(me, "deductions.cutoff"))) {
    const current = currentCutoff(manilaDate(new Date()), await loadCutoffRules(), await loadPayrollCutoffs());
    if (period.start !== current.start) back(fd, `Not added: your account can only add deductions to the current cutoff (${cutoffLabel(current)}).`, true);
  }
  if (!recurring && (await locked(period.start))) {
    back(fd, `Payroll for ${cutoffLabel(period)} is already finalized. Pick a later cutoff, or have an admin reopen that payroll first.`, true);
  }
  const emps = await sql<{ id: string; name: string }[]>`
    select id, first_name || ' ' || last_name as name from employees where id = any(${ids}::uuid[]) and active`;
  if (emps.length === 0) back(fd, "Employee not found.", true);

  const rows = emps.map((e) => ({
    employee_id: e.id, deduction_type_id: String(fd.get("type_id")), amount: own(e.id) ?? amount!, recurring,
    cutoff_start: period.start, remarks: remarksOf(fd), created_by: me.id,
  }));
  await sql`insert into employee_deductions ${sql(rows, "employee_id", "deduction_type_id", "amount", "recurring", "cutoff_start", "remarks", "created_by")}`;
  revalidatePath(PAGE);
  const when = recurring ? `every cutoff from ${cutoffLabel(period)}` : cutoffLabel(period);
  const who = emps.length === 1 ? emps[0].name : `${emps.length} employees`;
  back(fd, `Added ${typeName} for ${who} (${when}). Recompute that payroll to apply it.`);
}

export async function updateDeduction(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  if (!(await can(me, "deductions.edit"))) back(fd, "Not changed: your account is not allowed to edit or delete deductions.", true);
  const id = String(fd.get("id") ?? "");
  const amount = amountOf(fd);
  if (!UUID.test(id)) back(fd, "Deduction not found.", true);
  if (amount === null) back(fd, "Enter an amount greater than zero.", true);
  const [d] = await sql<{ recurring: boolean; cutoff_start: string | null }[]>`
    select recurring, cutoff_start::text from employee_deductions where id = ${id}`;
  if (!d) back(fd, "Deduction not found.", true);
  if (!d.recurring && (await locked(d.cutoff_start))) back(fd, "That cutoff's payroll is finalized, so this deduction can't be changed.", true);
  if (!(await typeNameOf(fd))) back(fd, "Pick a deduction type. You can add types under Settings → Deduction Type.", true);
  await sql`update employee_deductions set deduction_type_id = ${String(fd.get("type_id"))}, amount = ${amount}, remarks = ${remarksOf(fd)}, updated_at = now() where id = ${id}`;
  revalidatePath(PAGE);
  back(fd, "Deduction updated. Recompute that payroll to apply it.");
}

/** One-off: delete it. Recurring: stop it (earlier finalized payslips keep showing it). */
export async function removeDeduction(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  if (!(await can(me, "deductions.edit"))) back(fd, "Not changed: your account is not allowed to edit or delete deductions.", true);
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

/** Delete a deduction for good. Not allowed once it is on a finalized payroll (those payslips must not change). */
export async function deleteDeduction(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  if (!(await can(me, "deductions.edit"))) back(fd, "Not changed: your account is not allowed to edit or delete deductions.", true);
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back(fd, "Deduction not found.", true);
  const [d] = await sql<{ recurring: boolean; cutoff_start: string | null; on_final: boolean; type: string; employee: string }[]>`
    select d.recurring, d.cutoff_start::text, t.name as type, e.first_name || ' ' || e.last_name as employee,
           exists (select 1 from payroll_periods f where f.status <> 'draft' and (
             (d.recurring and (d.cutoff_start is null or f.period_end >= d.cutoff_start))
             or (not d.recurring and f.period_start = d.cutoff_start))) as on_final
    from employee_deductions d join deduction_types t on t.id = d.deduction_type_id join employees e on e.id = d.employee_id
    where d.id = ${id}`;
  if (!d) back(fd, "Deduction not found.", true);
  if (d.on_final) {
    back(fd, d.recurring
      ? "This repeating deduction is already on finalized payslips, so it can't be deleted. Use Edit → Stop repeating instead."
      : "That cutoff's payroll is finalized, so this deduction can't be deleted. An admin can reopen that payroll first.", true);
  }
  await sql`delete from employee_deductions where id = ${id}`;
  revalidatePath(PAGE);
  back(fd, `Deleted ${d.type} for ${d.employee}. Recompute that payroll if it was already computed.`);
}
