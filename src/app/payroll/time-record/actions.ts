"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount, scheduleStores } from "@/lib/accounts";
import { manilaDate } from "@/lib/attendance";
import { can } from "@/lib/permissions";
import { EMPLOYEE_PAY_GROUP, ensurePayGroups } from "@/lib/pay-groups";
import { applyFix, ensurePunchCorrections, isPunchFix, type PunchFix } from "@/lib/punch-corrections";
import { fmtTime } from "../../format";

const PAGE = "/payroll/time-record";
const DONE: Record<PunchFix, string> = {
  in: "marked as time in", out: "marked as time out", unmark: "no longer marked (read by order)",
  prev: "moved to the day before", next: "moved to the day after", reset: "put back on the day it is read on automatically",
};

/** Back to Time Record (the list or one employee's page) with a message; `back` is the page's own address. */
function backTo(back: string, msg: string) {
  const [path, query = ""] = back.split("?");
  const safe = path === PAGE || /^\/payroll\/time-record\/[0-9a-f-]{36}$/i.test(path) ? path : PAGE;
  const p = new URLSearchParams(query);
  p.set("msg", msg);
  return `${safe}?${p}`;
}

/**
 * Payroll → Time Record: correct one punch. Mark it as the day's time in / time out (or clear the mark), move it to
 * the work day before or after the one it is listed on, or let it be placed automatically again. Payroll and the payslip follow it
 * at the next Recompute. Refused when either day is in a finalized payroll: reopen that payroll first.
 */
export async function correctPunch(formData: FormData) {
  const back = String(formData.get("back") ?? PAGE);
  const user = await currentAccount();
  if (!user) redirect("/login");
  const id = String(formData.get("id") ?? "");
  const fix = String(formData.get("fix") ?? "");
  const day = String(formData.get("day") ?? "");
  if (!(await can(user, "timeRecord.correct"))) redirect(backTo(back, "Not changed: your account is not allowed to correct punches."));
  if (!/^\d+$/.test(id) || !isPunchFix(fix) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) redirect(backTo(back, "Not changed: punch not found."));
  await Promise.all([ensurePunchCorrections(), ensurePayGroups()]);
  const [p] = await sql<{ name: string; employee_id: string; store_id: string; punched_at: Date; direction: "in" | "out" | null; work_date: string | null; pay_group_id: string }[]>`
    select e.first_name || ' ' || e.last_name as name, e.id::text as employee_id, e.store_id::text, p.punched_at, p.direction, p.work_date::text,
           ${sql.unsafe(EMPLOYEE_PAY_GROUP)} as pay_group_id
    from punches p join employees e on e.id = p.employee_id join stores st on st.id = e.store_id
    where p.id = ${id}`;
  if (!p) redirect(backTo(back, "Not changed: punch not found."));
  const allowed = await scheduleStores(user);
  if (allowed && !allowed.includes(p.store_id)) redirect(backTo(back, "Not changed: you cannot change time for this employee."));

  const at = new Date(p.punched_at);
  const cal = manilaDate(at);
  const next = applyFix(fix, { direction: p.direction, workDate: p.work_date }, day, cal);
  if (!next) redirect(backTo(back, "Not changed: a punch can only be moved to the day before or after its own date."));

  // The days this punch leaves and joins must not be on a finalized payslip.
  const touched = [...new Set([day, next.workDate ?? cal, cal])];
  const [locked] = await sql<{ label: string }[]>`
    select to_char(period_start, 'Mon FMDD') || '–' || to_char(period_end, 'Mon FMDD, YYYY') as label
    from payroll_periods
    where status <> 'draft' and pay_group_id = ${p.pay_group_id}::uuid
      and exists (select 1 from unnest(${touched}::date[]) d where d between period_start and period_end)
    limit 1`;
  if (locked) redirect(backTo(back, `Not changed: this day is in a finalized payroll (${locked.label}). Reopen that payroll first.`));

  const cleared = next.direction === null && next.workDate === null;
  await sql`
    update punches set direction = ${next.direction}, work_date = ${next.workDate}::date,
      corrected_by = ${cleared ? null : user.username}, corrected_at = ${cleared ? null : new Date()}
    where id = ${id}`;
  revalidatePath(PAGE, "layout");
  const when = `${at.toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} ${fmtTime(at)}`;
  redirect(backTo(back, `${p.name}'s ${when} punch ${DONE[fix]}. Recompute any draft payroll that includes it.`));
}
