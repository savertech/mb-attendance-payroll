"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { ensureReturnsTable } from "@/lib/cashbond";
import { peso } from "../../format";

const PAGE = "/payroll/cashbond";
const UUID = /^[0-9a-f-]{36}$/i;
const back = (msg: string, err = false) => redirect(`${PAGE}?${err ? "err=1&" : ""}msg=${encodeURIComponent(msg)}`);

export async function returnCashbond(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  if (!(await can(me, "cashbond.return"))) back("Not changed: your account is not allowed to return CashBond.", true);
  const employeeId = String(fd.get("employee_id") ?? "");
  const amount = Math.round(Number(String(fd.get("amount") ?? "").replace(/,/g, "")) * 100) / 100;
  const on = String(fd.get("returned_on") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 300) || null;
  const max = Number(fd.get("balance"));
  if (!UUID.test(employeeId)) back("Employee not found.", true);
  if (!(amount > 0)) back("Enter the amount returned.", true);
  if (Number.isFinite(max) && amount > max + 0.005) back(`That is more than the CashBond balance of ${peso(max)}.`, true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) back("Pick the date it was returned.", true);
  const [emp] = await sql<{ name: string }[]>`select first_name || ' ' || last_name as name from employees where id = ${employeeId}`;
  if (!emp) back("Employee not found.", true);

  await ensureReturnsTable();
  await sql`insert into cashbond_returns (employee_id, amount, returned_on, note, created_by) values (${employeeId}, ${amount}, ${on}::date, ${note}, ${me.id})`;
  let stopped = 0;
  if (fd.get("stop") === "on") {
    const res = await sql`
      update employee_deductions d set active = false, updated_at = now()
      from deduction_types t
      where t.id = d.deduction_type_id and d.employee_id = ${employeeId} and d.recurring and d.active
        and lower(regexp_replace(t.name, '[^A-Za-z]', '', 'g')) = 'cashbond'`;
    stopped = res.count;
  }
  revalidatePath(PAGE);
  back(`Recorded ${peso(amount)} CashBond returned to ${emp.name}.${stopped ? " Their repeating CashBond deduction was stopped." : ""}`);
}

export async function undoReturn(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  if (!(await can(me, "cashbond.return"))) back("Not changed: your account is not allowed to return CashBond.", true);
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back("Return not found.", true);
  await sql`delete from cashbond_returns where id = ${id}`;
  revalidatePath(PAGE);
  back("Return removed. The CashBond balance is back.");
}
