"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { formValues, parseEmployee, type FormValues } from "@/lib/employee-form";

export interface SaveState {
  error: string;
  values: FormValues;
  n: number;
}

export async function saveEmployee(prev: SaveState | null, fd: FormData): Promise<SaveState> {
  const values = formValues(fd);
  const fail = (error: string): SaveState => ({ error, values, n: (prev?.n ?? 0) + 1 });
  if (!(await currentAccount())) return fail("Your session expired. Sign in again.");
  const parsed = parseEmployee(values);
  if ("error" in parsed) return fail(parsed.error);
  const e = parsed.data;
  const id = typeof values.id === "string" && /^[0-9a-f-]{36}$/i.test(values.id) ? values.id : null;

  let savedId: string;
  try {
    if (id) {
      await sql`
        update employees set ${sql(e as never, Object.keys(e) as never)}, updated_at = now() where id = ${id}`;
      savedId = id;
    } else {
      const [r] = await sql<{ id: string }[]>`insert into employees ${sql(e as never, Object.keys(e) as never)} returning id`;
      savedId = r.id;
    }
  } catch (err) {
    const c = (err as { code?: string; constraint_name?: string }).code;
    const name = (err as { constraint_name?: string }).constraint_name ?? "";
    if (c === "23505" && name.includes("device_user_id")) return fail(`Device ID ${e.device_user_id} is already used by another employee.`);
    if (c === "23505") return fail(`Employee no. ${e.employee_no} is already used.`);
    if (c === "23503") return fail("The chosen store or shift no longer exists.");
    throw err;
  }
  // Punches that arrived before this device ID was set get linked now.
  if (e.device_user_id) {
    await sql`update punches set employee_id = ${savedId} where device_user_id = ${e.device_user_id} and employee_id is null`;
  }
  revalidatePath("/employees");
  redirect(`/employees/${savedId}?saved=1`);
}

export interface DeleteState {
  error: string;
}

/**
 * Permanently delete an employee (admins only). Refused when payroll or cash advances exist for them,
 * because those records must be kept; mark the employee inactive instead.
 * Their schedule, attendance summaries, OT decisions and deductions are deleted; raw punches are kept but unlinked.
 */
export async function deleteEmployee(_prev: DeleteState | null, fd: FormData): Promise<DeleteState> {
  const me = await currentAccount();
  if (!me) return { error: "Your session expired. Sign in again." };
  if (me.role !== "admin") return { error: "Only admins can delete employees." };
  const id = String(fd.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Employee not found." };
  const [e] = await sql<{ employee_no: string; payroll: number; advances: number }[]>`
    select employee_no,
           (select count(*)::int from payroll_items where employee_id = ${id}) as payroll,
           (select count(*)::int from cash_advances where employee_id = ${id}) as advances
    from employees where id = ${id}`;
  if (!e) return { error: "Employee not found." };
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== e.employee_no) {
    return { error: `Type ${e.employee_no} to confirm.` };
  }
  if (e.payroll > 0 || e.advances > 0) {
    return { error: "This employee has payroll or cash advance records, which must be kept. Set their status to Separated / inactive instead." };
  }
  await sql.begin(async (tx) => {
    await tx`update punches set employee_id = null where employee_id = ${id}`;
    await tx`delete from overtime_requests where employee_id = ${id}`;
    await tx`delete from employee_deductions where employee_id = ${id}`;
    await tx`delete from employees where id = ${id}`; // attendance_days and schedule_overrides cascade
  });
  revalidatePath("/employees");
  redirect(`/employees?msg=${encodeURIComponent(`Employee ${e.employee_no} deleted.`)}`);
}
