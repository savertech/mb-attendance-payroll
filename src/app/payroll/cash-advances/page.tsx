import Link from "next/link";
import { FilterForm } from "../../filter-form";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { manilaDate } from "@/lib/attendance";
import { ensureEmploymentStatusColumn } from "@/lib/employment-status";
import { peso } from "../../format";
import { TableSearch } from "../../table-search";
import { EmployeePicker } from "../deductions/employee-picker";
import { currentAccount } from "@/lib/accounts";
import { FlashNotice } from "../../flash-notice";
import { DeleteAdvance } from "./delete-button";
import { AmountFields } from "./amount-fields";
import { EditInstallment } from "./edit-installment";
import { ensureCashAdvanceOverride } from "@/lib/cash-advance-override";
import { loadCutoffRules } from "@/lib/cutoff-settings";
import { cutoffFor, cutoffLabel } from "@/lib/deductions";
import { runPayroll } from "@/lib/payroll-run";
import { can, permissionsFor } from "@/lib/permissions";
import { ensureCashAdvanceApproval } from "@/lib/cash-advance-approval";

const PAGE = "/payroll/cash-advances";
const UUID = /^[0-9a-f-]{36}$/i;
const back = (msg: string, err = false): never => redirect(`${PAGE}?${new URLSearchParams({ msg, ...(err ? { err: "1" } : {}) })}`);

export const dynamic = "force-dynamic";

async function add(formData: FormData) {
  "use server";
  const me = await currentAccount();
  if (!me) back("Not added: sign in again.", true);
  await ensureCashAdvanceApproval();
  // Role Access: without "Approve/Reject CA" the new advance waits for someone who has it.
  const approved = await can(me, "ca.decide");
  const ids = [...new Set(formData.getAll("employee_id").map(String).filter((x) => UUID.test(x)))];
  // Several mode: each employee may have their own amount ("amt:<id>") and installment ("inst:<id>"); empty boxes use the main fields.
  const num = (k: string) => { const raw = String(formData.get(k) ?? "").trim(); if (raw === "") return null; const n = Math.round(Number(raw) * 100) / 100; return n > 0 ? n : NaN; };
  const mainAmount = num("amount"), mainInst = num("installment");
  if (ids.length === 0) back("Pick at least one employee.", true);
  const emps = await sql<{ id: string; name: string }[]>`
    select id, first_name || ' ' || last_name as name from employees where id = any(${ids}::uuid[]) and active order by last_name`;
  if (emps.length === 0) back("Those employees were not found.", true);
  // Per cutoff defaults to the amount (the whole advance comes off the next cutoff) unless one was typed.
  const each = emps.map((e) => {
    const own = num(`amt:${e.id}`);
    const amount = own ?? mainAmount;
    return { ...e, amount, installment: num(`inst:${e.id}`) ?? (own !== null ? own : mainInst) ?? amount };
  });
  const bad = each.filter((x) => !(Number(x.amount) > 0) || !(Number(x.installment) > 0));
  if (bad.length) {
    back(emps.length === 1 || bad.length === emps.length
      ? "Not added: enter an amount and a per-cutoff installment greater than zero."
      : `Not added: no amount or per-cutoff installment for ${bad.length <= 3 ? bad.map((x) => x.name).join(", ") : `${bad.length} employees`}. Type theirs or fill in the main boxes.`, true);
  }
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;
  const granted_on = manilaDate(new Date());
  const status = approved ? "active" : "pending";
  const rows = each.map((x) => ({ employee_id: x.id, granted_on, amount: x.amount!, installment: Math.min(x.installment!, x.amount!), balance: x.amount!, note, status }));
  await sql`insert into cash_advances ${sql(rows, "employee_id", "granted_on", "amount", "installment", "balance", "note", "status")}`;
  revalidatePath(PAGE);
  const total = rows.reduce((t, r) => t + r.amount, 0);
  const wait = approved ? "" : " It waits for approval before payroll deducts it.";
  back(emps.length === 1
    ? `Added a ${peso(rows[0].amount)} cash advance for ${emps[0].name}.${wait}`
    : `Added cash advances for ${emps.length} employees (${peso(total)} in total).${wait.replace("It waits", "They wait")}`);
}

/** Approve or reject a pending cash advance (Role Access "Approve/Reject CA", checked here on the server). */
async function decideAdvance(formData: FormData) {
  "use server";
  const me = await currentAccount();
  if (!(await can(me, "ca.decide"))) back("Not changed: your account is not allowed to approve or reject cash advances.", true);
  await ensureCashAdvanceApproval();
  const id = String(formData.get("id") ?? "");
  const approve = String(formData.get("decision")) === "approve";
  if (!UUID.test(id)) back("Cash advance not found.", true);
  const [c] = await sql<{ name: string; amount: string }[]>`
    update cash_advances c set status = ${approve ? "active" : "rejected"}, decided_by = ${me!.id}, decided_at = now()
    from employees e where e.id = c.employee_id and c.id = ${id} and c.status = 'pending'
    returning e.first_name || ' ' || e.last_name as name, c.amount::text`;
  if (!c) back("Not changed: that cash advance is no longer waiting for approval.", true);
  revalidatePath(PAGE);
  back(approve
    ? `Approved ${c.name}'s ${peso(Number(c.amount))} cash advance. Recompute any draft payroll to deduct it.`
    : `Rejected ${c.name}'s ${peso(Number(c.amount))} cash advance.`);
}

/**
 * Delete a cash advance (admins only). Refused once any installment was deducted in a finalized payroll, because the
 * payslips already show it; reopen that payroll first (which reverses the installment), or Cancel the advance instead.
 */
async function remove(formData: FormData) {
  "use server";
  const me = await currentAccount();
  if (!(await can(me, "ca.delete"))) back("Not deleted: your account is not allowed to delete cash advances.", true);
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) back("Not deleted: cash advance not found.", true);
  const [c] = await sql<{ name: string; amount: string; paid: number; periods: string | null }[]>`
    select e.first_name || ' ' || e.last_name as name, c.amount::text,
      (select count(*)::int from cash_advance_payments p where p.cash_advance_id = c.id) as paid,
      (select string_agg(distinct to_char(pp.period_start, 'Mon FMDD') || '–' || to_char(pp.period_end, 'Mon FMDD, YYYY'), '; ')
         from cash_advance_payments p join payroll_items i on i.id = p.payroll_item_id join payroll_periods pp on pp.id = i.period_id
         where p.cash_advance_id = c.id) as periods
    from cash_advances c join employees e on e.id = c.employee_id where c.id = ${id}`;
  if (!c) back("Not deleted: cash advance not found.", true);
  if (c.paid > 0) {
    back(`Not deleted: ${c.name}'s ${peso(Number(c.amount))} cash advance already has installments in finalized payroll (${c.periods}). Reopen that payroll first, or use Cancel to stop further installments.`, true);
  }
  await sql`delete from cash_advances where id = ${id}`;
  revalidatePath(PAGE);
  back(`Deleted ${c.name}'s ${peso(Number(c.amount))} cash advance. Recompute any draft payroll so it no longer deducts it.`);
}

/**
 * Change the Per cutoff amount of an active cash advance (admins only). "once": a one-time amount for the current
 * cutoff (by Settings cut-off rules), after which the regular amount applies again. "all": the regular amount from now on.
 * Finalized payroll is not touched; a draft payroll for the current cutoff is recomputed so it shows the new amount.
 */
async function editInstallment(formData: FormData) {
  "use server";
  const me = await currentAccount();
  if (!me || me.role !== "admin") back("Not changed: only admins can edit the per cutoff amount.", true);
  await ensureCashAdvanceOverride();
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) back("Not changed: cash advance not found.", true);
  const scope = String(formData.get("scope")) === "all" ? "all" : "once";
  const value = Math.round(Number(String(formData.get("installment") ?? "").trim()) * 100) / 100;
  const [c] = await sql<{ name: string; balance: string; installment: string; status: string }[]>`
    select e.first_name || ' ' || e.last_name as name, c.balance::text, c.installment::text, c.status
    from cash_advances c join employees e on e.id = c.employee_id where c.id = ${id}`;
  if (!c) back("Not changed: cash advance not found.", true);
  if (c.status !== "active") back(`Not changed: ${c.name}'s cash advance is ${c.status}.`, true);
  if (!(value > 0)) back("Not changed: enter a per cutoff amount greater than zero.", true);
  if (value > Number(c.balance)) back(`Not changed: ${peso(value)} is more than ${c.name}'s remaining balance of ${peso(Number(c.balance))}.`, true);
  const current = cutoffFor(manilaDate(new Date()), await loadCutoffRules());
  const label = cutoffLabel(current);
  // Payroll periods for the current cutoff: a finalized one is locked; draft ones get recomputed below.
  const periods = await sql<{ id: string; status: string }[]>`
    select id, status from payroll_periods where period_start <= ${current.start}::date and period_end >= ${current.start}::date`;
  if (scope === "once" && periods.some((p) => p.status === "finalized")) {
    back(`Not changed: the ${label} payroll is already finalized. Reopen it first, then edit again.`, true);
  }
  if (scope === "all") {
    await sql`update cash_advances set installment = ${value}, next_installment = null, next_installment_cutoff = null where id = ${id}`;
  } else {
    // Same as the regular amount means no one-time change.
    const same = value === Number(c.installment);
    await sql`update cash_advances set next_installment = ${same ? null : value}, next_installment_cutoff = ${same ? null : current.start}::date where id = ${id}`;
  }
  let recomputed = 0, failed = false;
  for (const p of periods.filter((x) => x.status === "draft")) {
    try { await runPayroll(p.id); recomputed++; } catch { failed = true; }
  }
  revalidatePath(PAGE);
  revalidatePath("/payroll", "layout");
  const after = failed ? ` Recompute the ${label} payroll to use it.` : recomputed ? ` The ${label} draft payroll was recomputed.` : "";
  back(scope === "all"
    ? `${c.name}'s per cutoff is now ${peso(value)} for this and all succeeding cutoffs.${after}`
    : `${c.name}'s ${label} cutoff will deduct ${peso(value)}, then back to ${peso(Number(c.installment))}.${after}`);
}

async function cancel(formData: FormData) {
  "use server";
  await sql`update cash_advances set status = 'cancelled' where id = ${String(formData.get("id"))} and status = 'active'`;
  revalidatePath("/payroll/cash-advances");
}

export default async function CashAdvances({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; from?: string; to?: string }> }) {
  const q = await searchParams;
  const me = await currentAccount();
  const isAdmin = me?.role === "admin";
  const [perms] = await Promise.all([permissionsFor(me), ensureCashAdvanceApproval()]);
  // Optional Granted date range filter for the list.
  const isDay = (v?: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "") && !Number.isNaN(Date.parse(v!));
  let from = isDay(q.from) ? q.from! : "", to = isDay(q.to) ? q.to! : "";
  if (from && to && to < from) [from, to] = [to, from];
  const [, , rules] = await Promise.all([ensureEmploymentStatusColumn(), ensureCashAdvanceOverride(), loadCutoffRules()]);
  const current = cutoffFor(manilaDate(new Date()), rules);
  const currentLabel = cutoffLabel(current);
  // A one-time amount shows until its cutoff has passed (finalizing that payroll clears it).
  const oneTimeFor = (r: { next_installment: string | null; next_installment_cutoff: string | null }) =>
    r.next_installment == null ? null : r.next_installment_cutoff == null ? "next cutoff" : r.next_installment_cutoff >= current.start ? cutoffLabel(cutoffFor(r.next_installment_cutoff, rules)) : null;
  const emps = await sql<{ id: string; label: string; store_id: string; store: string; position: string | null; rate_type: string; employment_status: string | null }[]>`
    select e.id, e.last_name || ', ' || e.first_name || ' · ' || e.employee_no || ' (' || s.name || ')' as label,
           e.store_id, s.name as store, nullif(trim(e.position), '') as position, e.rate_type, e.employment_status
    from employees e join stores s on s.id = e.store_id where e.active order by e.last_name, e.first_name`;
  const rows = await sql<{ id: string; name: string; employee_no: string; store: string; granted_on: string; amount: string; installment: string; next_installment: string | null; next_installment_cutoff: string | null; balance: string; status: string; note: string | null }[]>`
    select c.id, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, c.granted_on::text, c.amount::text,
           c.installment::text, c.next_installment::text, c.next_installment_cutoff::text, c.balance::text, c.status, c.note
    from cash_advances c join employees e on e.id = c.employee_id join stores s on s.id = e.store_id
    where true ${from ? sql`and c.granted_on >= ${from}::date` : sql``} ${to ? sql`and c.granted_on <= ${to}::date` : sql``}
    order by (c.status = 'pending') desc, (c.status = 'active') desc, c.granted_on desc`;
  return (
    <>
      <p className="muted">Cash advances with an installment per cutoff. Installments are deducted each cutoff and applied when payroll is finalized.</p>
      {q.msg && <FlashNotice text={q.msg} kind={q.err ? "error" : "success"} seconds={q.err ? 15 : 10} />}
      <section className="card stack">
        <h2>Add a cash advance</h2>
        <form action={add} className="deduction-form">
          <div className="emp-field">
            <EmployeePicker fields={[{ key: "amt", label: "Amount" }, { key: "inst", label: "Per cutoff", follows: "amt" }]} emps={emps.map((e) => ({ id: e.id, label: e.label, storeId: e.store_id, store: e.store, position: e.position, rateType: e.rate_type, status: e.employment_status }))} />
          </div>
          <AmountFields />
          <label className="wide">Note<input name="note" maxLength={300} /></label>
          <div><button type="submit">Add cash advance</button></div>
        </form>
      </section>
      <FilterForm className="toolbar no-print">
        <label>From<input type="date" name="from" defaultValue={from} /></label>
        <label>To<input type="date" name="to" defaultValue={to} /></label>
        <button type="submit" className="secondary">Filter</button>
        {(from || to) && <Link className="button-secondary" href="/payroll/cash-advances">Show all</Link>}
        {(from || to) && <span className="muted">{rows.length} cash advance{rows.length === 1 ? "" : "s"} granted {from && to ? `${from} to ${to}` : from ? `from ${from}` : `up to ${to}`}</span>}
      </FilterForm>
      {rows.length > 0 && <TableSearch tableId="cash-advances" placeholder="Search employee name, ID or store" />}
      <div className="table-wrap">
        <table id="cash-advances" className="freeze-first">
          <thead><tr><th>Employee</th><th>Store</th><th>Granted</th><th className="num">Amount</th><th className="num">Per cutoff</th><th className="num">Balance</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="muted">{from || to ? "No cash advances granted in these dates." : "No cash advances."}</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} data-search={`${r.name} ${r.employee_no} ${r.store}`.toLowerCase()}>
                <td><span className="emp-name">{r.name}</span> <span className="muted">{r.employee_no}</span>{r.note && <div className="muted">{r.note}</div>}</td><td>{r.store}</td><td>{r.granted_on}</td>
                <td className="num">{peso(Number(r.amount))}</td><td className="num">
                  {(() => {
                    const once = r.status === "active" ? oneTimeFor(r) : null;
                    return once
                      ? <>{peso(Number(r.next_installment))}<div className="muted ca-once">{once} only, then {peso(Number(r.installment))}</div></>
                      : peso(Number(r.installment));
                  })()}
                  {isAdmin && r.status === "active" && (
                    <div><EditInstallment action={editInstallment} id={r.id} current={Number(oneTimeFor(r) ? r.next_installment : r.installment)} regular={Number(r.installment)} cutoff={currentLabel} label={`${r.name}'s ${peso(Number(r.amount))} cash advance`} /></div>
                  )}
                </td>
                <td className="num"><b>{peso(Number(r.balance))}</b></td>
                <td><span className={`chip p-${r.status}`}>{r.status}</span></td>
                <td>
                  <div className="row-actions">
                    {r.status === "active" && <form action={cancel}><input type="hidden" name="id" value={r.id} /><button className="secondary small-btn" type="submit">Cancel</button></form>}
                    {r.status === "pending" && perms["ca.decide"] && (
                      <>
                        <form action={decideAdvance}>
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approve" />
                          <button className="small-btn" type="submit">Approve</button>
                        </form>
                        <form action={decideAdvance}>
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="reject" />
                          <button className="secondary small-btn" type="submit">Reject</button>
                        </form>
                      </>
                    )}
                    {perms["ca.delete"] && <DeleteAdvance action={remove} id={r.id} label={`${r.name}'s ${peso(Number(r.amount))} cash advance`} />}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
