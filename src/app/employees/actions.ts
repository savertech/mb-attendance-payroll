"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { ensurePayGroups } from "@/lib/pay-groups";
import { currentAccount } from "@/lib/accounts";
import { formValues, parseEmployee, type FormValues } from "@/lib/employee-form";
import { ensureEmploymentStatusColumn, loadEmploymentStatuses } from "@/lib/employment-status";
import { CUSTOM_CHOICES, ensureOvertimeRates, ensurePayRates } from "@/lib/pay-rates";
import { can } from "@/lib/permissions";
import { loadShiftStores, shiftAppliesTo } from "@/lib/shift-stores";

export interface SaveState {
  error: string;
  values: FormValues;
  n: number;
}

export async function saveEmployee(prev: SaveState | null, fd: FormData): Promise<SaveState> {
  const values = formValues(fd);
  const fail = (error: string): SaveState => ({ error, values, n: (prev?.n ?? 0) + 1 });
  const me = await currentAccount();
  if (!me) return fail("Your session expired. Sign in again.");
  // Role Access "Edit Employees Details": adding a new employee is always allowed, changing a saved one is not.
  if (typeof values.id === "string" && values.id && !(await can(me, "employees.edit"))) return fail("Not saved: your account can't edit employee details.");
  // Rate type: a rate from Settings → Rates sets the basis and amount (taken from the database, not the form);
  // a custom choice keeps the amount typed in.
  await ensurePayRates();
  const choice = typeof values.pay_rate === "string" ? values.pay_rate : "";
  let pay_rate_id: string | null = null;
  if (/^[0-9a-f-]{36}$/i.test(choice)) {
    const [r] = await sql<{ basis: string; amount: string }[]>`select basis, amount::text from pay_rates where id = ${choice}`;
    if (!r) return fail("That rate was deleted. Choose another rate type.");
    pay_rate_id = choice;
    values.rate_type = r.basis;
    values.rate = r.amount;
  } else if (choice in CUSTOM_CHOICES) {
    values.rate_type = CUSTOM_CHOICES[choice as keyof typeof CUSTOM_CHOICES];
    // Role Access "Custom Rate Type": without it, a custom amount can only be kept exactly as it is on an existing employee.
    if (!(await can(me, "employees.customRate"))) {
      const eid = typeof values.id === "string" && /^[0-9a-f-]{36}$/i.test(values.id) ? values.id : null;
      const [cur] = eid ? await sql<{ pay_rate_id: string | null; rate_type: string; rate: string; overtime_rate_id: string | null }[]>`
        select pay_rate_id, rate_type, rate::text, overtime_rate_id from employees where id = ${eid}` : [];
      const unchanged = cur && !cur.pay_rate_id && cur.rate_type === values.rate_type && Number(cur.rate) === Number(values.rate)
        && (cur.overtime_rate_id ?? "") === (typeof values.overtime_rate === "string" ? values.overtime_rate : "");
      if (!unchanged) return fail("Your account can't use a custom rate. Pick a rate from Settings → Rates.");
    }
  } else if (choice) {
    return fail("Choose a rate type.");
  }
  // Overtime rate on the profile: only used with a custom amount (a Rate type brings its own). Blank = none.
  await ensureOvertimeRates();
  const otChoice = typeof values.overtime_rate === "string" ? values.overtime_rate : "";
  let overtime_rate_id: string | null = null;
  if (otChoice && !pay_rate_id) {
    if (!/^[0-9a-f-]{36}$/i.test(otChoice)) return fail("Choose an overtime rate.");
    const [o] = await sql<{ id: string }[]>`select id from overtime_rates where id = ${otChoice}`;
    if (!o) return fail("That overtime rate was deleted. Choose another one.");
    overtime_rate_id = o.id;
  }
  const parsed = parseEmployee(values);
  if ("error" in parsed) return fail(parsed.error);
  // Pay group: blank = follow the store's pay group (Settings → Pay Groups & Cut-off).
  let pay_group_id: string | null | undefined;
  if (typeof values.pay_group === "string") {
    await ensurePayGroups();
    pay_group_id = null;
    if (values.pay_group) {
      if (!/^[0-9a-f-]{36}$/i.test(values.pay_group)) return fail("Choose a pay group.");
      const [g] = await sql<{ id: string }[]>`select id from pay_groups where id = ${values.pay_group}`;
      if (!g) return fail("That pay group was deleted. Choose another one.");
      pay_group_id = g.id;
    }
  }
  const e = { ...parsed.data, pay_rate_id, overtime_rate_id, ...(pay_group_id !== undefined ? { pay_group_id } : {}) };
  const id = typeof values.id === "string" && /^[0-9a-f-]{36}$/i.test(values.id) ? values.id : null;
  // Usual shift must be one set for the store (Settings → Stores & Shifts). An unchanged store + shift is kept as it was.
  if (e.shift_id && !shiftAppliesTo(await loadShiftStores(), e.shift_id, e.store_id)) {
    const [cur] = id ? await sql<{ store_id: string; shift_id: string | null }[]>`select store_id, shift_id from employees where id = ${id}` : [];
    if (!cur || cur.store_id !== e.store_id || cur.shift_id !== e.shift_id) return fail("That shift isn't set for this store. Choose another shift, or tick the store for it in Settings → Stores & shifts.");
  }
  await ensureEmploymentStatusColumn();
  if (e.employment_status && !(await loadEmploymentStatuses()).includes(e.employment_status)) return fail("Choose an employment status from the list.");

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
  // Separated: take them off later draft payrolls straight away (finalized ones are never changed).
  if (!e.active && e.separated_on) {
    await sql`delete from payroll_items i using payroll_periods p
              where p.id = i.period_id and p.status = 'draft' and p.period_start > ${e.separated_on}::date and i.employee_id = ${savedId}`;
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

/** Set the employment status of several employees at once (from the Employees list). */
export async function setEmploymentStatus(fd: FormData) {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  const ids = fd.getAll("ids").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const st = String(fd.get("employment_status") ?? "");
  const back = String(fd.get("back") ?? "/employees");
  const to = (msg: string) => {
    const u = new URL(back.startsWith("/employees") ? back : "/employees", "http://x");
    u.searchParams.set("msg", msg);
    redirect(u.pathname + u.search);
  };
  if (!(await can(me, "employees.edit"))) to("Not changed: your account can't edit employee details.");
  if (!ids.length) to("Tick the employees to update first.");
  if (st !== "" && !(await loadEmploymentStatuses()).includes(st)) to("Choose an employment status.");
  await ensureEmploymentStatusColumn();
  const res = await sql`update employees set employment_status = ${st || null}, updated_at = now() where id = any(${ids}::uuid[])`;
  revalidatePath("/employees");
  to(`Set ${res.count} employee${res.count === 1 ? "" : "s"} to ${st || "Not set"}.`);
}

/**
 * Delete several ticked employees at once (admins only, typed DELETE). Same rules as deleteEmployee: anyone with payroll or
 * cash advance records is skipped and named in the message.
 */
export async function bulkDeleteEmployees(fd: FormData) {
  const me = await currentAccount();
  if (!me) redirect("/login");
  const back = String(fd.get("back") ?? "/employees");
  const to = (msg: string, err = false): never => {
    const u = new URL(back.startsWith("/employees") ? back : "/employees", "http://x");
    u.searchParams.set("msg", msg);
    if (err) u.searchParams.set("err", "1"); else u.searchParams.delete("err");
    redirect(u.pathname + u.search);
  };
  if (me.role !== "admin") to("Not deleted: only admins can delete employees.", true);
  const ids = [...new Set(fd.getAll("ids").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
  if (!ids.length) to("Not deleted: tick the employees to delete first.", true);
  if (fd.get("backup_ok") !== "on") to("Not deleted: tick the box to confirm you made a backup.", true);
  if (String(fd.get("confirm_delete") ?? "").trim().toUpperCase() !== "DELETE") to("Not deleted: type DELETE to confirm.", true);
  const emps = await sql<{ id: string; name: string; payroll: number; advances: number }[]>`
    select e.id, e.first_name || ' ' || e.last_name as name,
           (select count(*)::int from payroll_items where employee_id = e.id) as payroll,
           (select count(*)::int from cash_advances where employee_id = e.id) as advances
    from employees e where e.id = any(${ids}::uuid[]) order by e.last_name, e.first_name`;
  const ok = emps.filter((e) => e.payroll === 0 && e.advances === 0).map((e) => e.id);
  const kept = emps.filter((e) => e.payroll > 0 || e.advances > 0).map((e) => e.name);
  if (ok.length) {
    await sql.begin(async (tx) => {
      await tx`update punches set employee_id = null where employee_id = any(${ok}::uuid[])`;
      await tx`delete from overtime_requests where employee_id = any(${ok}::uuid[])`;
      await tx`delete from employee_deductions where employee_id = any(${ok}::uuid[])`;
      await tx`delete from employees where id = any(${ok}::uuid[])`; // attendance_days and schedule_overrides cascade
    });
    revalidatePath("/employees");
  }
  const skipped = kept.length
    ? ` Not deleted: ${kept.length <= 5 ? kept.join(", ") : `${kept.slice(0, 5).join(", ")} and ${kept.length - 5} more`} (they have payroll or cash advance records; set them to Separated / inactive instead).`
    : "";
  to(ok.length ? `Deleted ${ok.length} employee${ok.length === 1 ? "" : "s"}.${skipped}` : `Nothing deleted.${skipped}`, !ok.length || kept.length > 0);
}
