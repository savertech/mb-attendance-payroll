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
