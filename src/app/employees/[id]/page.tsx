import Link from "next/link";
import { ensureSeparationDates } from "@/lib/separation";
import { notFound } from "next/navigation";
import { sql } from "@/lib/db";
import { ensureEmploymentStatusColumn } from "@/lib/employment-status";
import { ensureOvertimeRates, ensurePayRates } from "@/lib/pay-rates";
import type { FormValues } from "@/lib/employee-form";
import { EmployeeForm } from "../employee-form";
import { formOptions } from "../options";
import { ensurePayGroups } from "@/lib/pay-groups";
import { can } from "@/lib/permissions";
import { DeleteEmployee } from "../delete-form";
import { currentAccount } from "@/lib/accounts";

export const dynamic = "force-dynamic";

export default async function EditEmployee({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await ensureSeparationDates();
  await ensureEmploymentStatusColumn();
  await ensurePayRates();
  await ensureOvertimeRates();
  await ensurePayGroups();
  const [e] = await sql<Record<string, unknown>[]>`
    select employee_no, first_name, last_name, position, coalesce(employment_status, '') as employment_status, store_id::text, coalesce(shift_id::text, '') as shift_id, rest_days,
           rate_type, rate::text, coalesce(pay_rate_id::text, 'custom-' || rate_type) as pay_rate, coalesce(overtime_rate_id::text, '') as overtime_rate, coalesce(pay_group_id::text, '') as pay_group, hours_per_day::text, minimum_wage_earner, coalesce(device_user_id, '') as device_user_id,
           sss_no, philhealth_no, pagibig_no, tin, phone, email, address, birth_date::text, hired_on::text,
           emergency_contact, emergency_phone, active, separated_on::text, notes
    from employees where id = ${id}`;
  if (!e) notFound();
  const { stores, shifts, statuses, rates, otRates, payGroups } = await formOptions();
  const initial: FormValues = {};
  for (const [k, v] of Object.entries(e)) {
    if (k === "rest_days") initial[k] = (v as number[]).map(String);
    else if (typeof v === "boolean") initial[k] = v ? "1" : "0";
    else initial[k] = v == null ? "" : String(v);
  }
  const me = await currentAccount();
  const [stats] = await sql<{ punches: number; last: Date | null; has_pin: boolean; payroll: number; advances: number }[]>`
    select (select count(*)::int from punches where employee_id = ${id}) as punches,
           (select max(punched_at) from punches where employee_id = ${id}) as last,
           (select pin_hash is not null from employees where id = ${id}) as has_pin,
           (select count(*)::int from payroll_items where employee_id = ${id}) as payroll,
           (select count(*)::int from cash_advances where employee_id = ${id}) as advances`;
  return (
    <>
      <Link href="/employees" className="muted">← Employees</Link>
      <div className="head">
        <h1>{String(e.first_name)} {String(e.last_name)}</h1>
        <span className="muted">
          {String(e.employee_no)} · {stats.punches} punches recorded
          {stats.last ? ` · last ${new Date(stats.last).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" })}` : ""}
          {" · "}time clock PIN {stats.has_pin ? "set" : "not set"} (<Link className="link" href={`/employees/pins?q=${encodeURIComponent(String(e.employee_no))}`}>manage</Link>)
        </span>
      </div>
      {saved && <p className="notice success">Saved.</p>}
      <EmployeeForm readOnly={!(await can(me, "employees.edit"))} allowCustom={await can(me, "employees.customRate")} id={id} initial={initial} stores={stores} shifts={shifts} statuses={statuses} rates={rates} otRates={otRates} payGroups={payGroups} />
      {me?.role === "admin" && (
        <DeleteEmployee
          id={id}
          employeeNo={String(e.employee_no)}
          blocked={stats.payroll > 0 || stats.advances > 0
            ? `Can't delete: this employee appears in ${stats.payroll} payroll record(s) and ${stats.advances} cash advance(s), which must be kept. Set their status to Separated / inactive instead.`
            : null}
        />
      )}
    </>
  );
}
