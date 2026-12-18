import Link from "next/link";
import { FilterForm } from "../../filter-form";
import { DeleteDeduction } from "./delete-button";
import { can } from "@/lib/permissions";
import { currentAccount } from "@/lib/accounts";
import { EmployeePicker } from "./employee-picker";
import { ensureEmploymentStatusColumn } from "@/lib/employment-status";
import { sql } from "@/lib/db";
import { manilaDate } from "@/lib/attendance";
import { currentCutoff, cutoffByStart, cutoffLabel, cutoffOptions, withPayrolls } from "@/lib/deductions";
import { loadCutoffRules, loadPayrollCutoffs } from "@/lib/cutoff-settings";
import { peso } from "../../format";
import { addDeduction, removeDeduction, updateDeduction } from "./actions";

export const dynamic = "force-dynamic";

type Search = { cutoff?: string; store?: string; q?: string; type?: string; msg?: string; err?: string };

interface Row {
  id: string; employee: string; employee_no: string; store: string; type: string; type_id: string; amount: string;
  recurring: boolean; active: boolean; cutoff_start: string | null; remarks: string | null;
  added_by: string | null; created_at: Date; period_status: string | null; on_final: boolean;
}

export default async function Deductions({ searchParams }: { searchParams: Promise<Search> }) {
  const q = await searchParams;
  const me = await currentAccount();
  const [canEdit, canPickCutoff] = await Promise.all([can(me, "deductions.edit"), can(me, "deductions.cutoff")]);
  const today = manilaDate(new Date());
  const [rules, opened] = await Promise.all([loadCutoffRules(), loadPayrollCutoffs()]);
  const current = currentCutoff(today, rules, opened);
  const all = q.cutoff === "all";
  const view = all ? null : cutoffByStart(q.cutoff ?? "", rules, opened) ?? current;
  const storeId = q.store && /^[0-9a-f-]{36}$/i.test(q.store) ? q.store : "";
  const typeId = q.type && /^[0-9a-f-]{36}$/i.test(q.type) ? q.type : "";
  const search = (q.q ?? "").trim().slice(0, 100);
  const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const options = withPayrolls(cutoffOptions(today, 2, 3, rules), opened);
  if (view && !options.some((o) => o.start === view.start)) options.push(view);
  options.sort((a, b) => a.start.localeCompare(b.start));

  await ensureEmploymentStatusColumn();
  const [emps, types, stores, rows] = await Promise.all([
    sql<{ id: string; label: string; store_id: string; store: string; position: string | null; rate_type: string; employment_status: string | null }[]>`
      select e.id, e.last_name || ', ' || e.first_name || ' · ' || e.employee_no || ' (' || s.name || ')' as label,
             e.store_id, s.name as store, nullif(trim(e.position), '') as position, e.rate_type, e.employment_status
      from employees e join stores s on s.id = e.store_id where e.active order by e.last_name, e.first_name`,
    sql<{ id: string; name: string }[]>`select id, name from deduction_types order by name`,
    sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`,
    sql<Row[]>`
      select d.id, e.first_name || ' ' || e.last_name as employee, e.employee_no, s.name as store, t.name as type, d.deduction_type_id as type_id, d.amount::text,
             d.recurring, d.active, d.cutoff_start::text, d.remarks, a.display_name as added_by, d.created_at, p.status as period_status,
             (d.recurring and exists (select 1 from payroll_periods f where f.status <> 'draft'
               and (d.cutoff_start is null or f.period_end >= d.cutoff_start))) as on_final
      from employee_deductions d
      join employees e on e.id = d.employee_id join stores s on s.id = e.store_id
      join deduction_types t on t.id = d.deduction_type_id
      left join accounts a on a.id = d.created_by
      left join payroll_periods p on p.period_start = d.cutoff_start and not d.recurring
      where true
        ${storeId ? sql`and e.store_id = ${storeId}` : sql``}
        ${typeId ? sql`and d.deduction_type_id = ${typeId}` : sql``}
        ${search ? sql`and (e.first_name ilike ${like} or e.last_name ilike ${like}
              or (e.first_name || ' ' || e.last_name) ilike ${like} or (e.last_name || ', ' || e.first_name) ilike ${like}
              or e.employee_no ilike ${like} or s.name ilike ${like})` : sql``}
        ${view ? sql`and d.active and (
              (not d.recurring and d.cutoff_start = ${view.start}::date)
              or (d.recurring and (d.cutoff_start is null or d.cutoff_start <= ${view.start}::date)))` : sql``}
      order by d.active desc, d.cutoff_start desc nulls last, s.name, e.last_name, d.created_at`,
  ]);
  const total = rows.filter((r) => r.active).reduce((a, r) => a + Number(r.amount), 0);
  const backParams = new URLSearchParams({ cutoff: view ? view.start : "all" });
  if (storeId) backParams.set("store", storeId);
  if (search) backParams.set("q", search);
  if (typeId) backParams.set("type", typeId);
  const backUrl = `/payroll/deductions?${backParams}`;
  const filtered = !!(storeId || search || typeId);
  const defaultApplies = view && view.start >= current.start ? view.start : current.start;

  return (
    <>
      <p className="muted">
        Extra deductions per employee, such as cash shortages, damages or uniforms. They come off the cutoff you pick and show on the
        payslip with their remarks. Government contributions and cash advances are handled separately.
      </p>
      {q.msg && <p className={`notice ${q.err ? "error" : "success"}`}>{q.msg}</p>}

      <section className="card stack">
        <h2>Add a deduction</h2>
        <form action={addDeduction} className="deduction-form">
          <input type="hidden" name="back" value={backUrl} />
          <div className="emp-field">
            <EmployeePicker emps={emps.map((e) => ({ id: e.id, label: e.label, storeId: e.store_id, store: e.store, position: e.position, rateType: e.rate_type, status: e.employment_status }))} />
          </div>
          <label>
            <span className="label-row">Deduction type <Link className="link" href="/settings/deduction-types">Manage types</Link></span>
            <select name="type_id" required defaultValue="">
              <option value="" disabled>{types.length ? "Choose…" : "No types yet"}</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <label>Amount (₱)<input type="number" name="amount" min="0.01" step="0.01" className="small" /></label>
          <label>Cutoff
            <select name="applies" defaultValue={canPickCutoff ? defaultApplies : current.start}>
              {options.filter((o) => canPickCutoff || o.start === current.start).map((o) => <option key={o.start} value={o.start}>{cutoffLabel(o)}{o.start === current.start ? " (current)" : ""}</option>)}
            </select>
          </label>
          <label className="wide"><span>Remarks <span className="muted">(shown on the payslip)</span></span>
            <input name="remarks" maxLength={300} placeholder="e.g. Register short on Nov 28, closing shift" />
          </label>
          <label className="check-label"><input type="checkbox" name="recurring" /> Repeat every cutoff from then on</label>
          <div><button type="submit">Add deduction</button></div>
        </form>
      </section>

      <FilterForm className="toolbar">
        <label>Search
          <input type="search" name="q" defaultValue={search} placeholder="Name, employee ID or store" />
        </label>
        <label>Show
          <select name="cutoff" defaultValue={view ? view.start : "all"}>
            {options.map((o) => <option key={o.start} value={o.start}>{cutoffLabel(o)}</option>)}
            <option value="all">All deductions</option>
          </select>
        </label>
        <label>Store
          <select name="store" defaultValue={storeId}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Deduction type
          <select name="type" defaultValue={typeId}>
            <option value="">All types</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <button type="submit" className="secondary">Show</button>
        {filtered && (
          <Link className="link" href={`/payroll/deductions?cutoff=${view ? view.start : "all"}`}>Clear</Link>
        )}
      </FilterForm>

      <div className="table-wrap">
        <table className="deductions freeze-first">
          <thead>
            <tr><th>Employee</th><th>Store</th><th>Deduction type</th><th>Remarks</th><th>Cutoff</th><th className="num">Amount</th><th></th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} className="muted">{filtered ? "No deductions match these filters." : view ? `No deductions for ${cutoffLabel(view)}.` : "No deductions yet."}</td></tr>
            )}
            {rows.map((r) => {
              const p = r.cutoff_start ? cutoffByStart(r.cutoff_start, rules, opened) : null;
              const isLocked = !r.recurring && !!r.period_status && r.period_status !== "draft";
              return (
                <tr key={r.id} className={r.active ? "" : "inactive"}>
                  <td><span className="emp-name">{r.employee}</span><div className="muted">{r.employee_no}</div></td>
                  <td>{r.store}</td>
                  <td>{r.type}</td>
                  <td className="remarks-cell">
                    {r.remarks ?? <span className="muted">—</span>}
                    {r.added_by && <div className="muted small-note">Added by {r.added_by}</div>}
                  </td>
                  <td>
                    {r.recurring ? <>Every cutoff{p ? ` from ${cutoffLabel(p)}` : ""}</> : p ? cutoffLabel(p) : "—"}
                    {!r.active && <div><span className="chip">stopped</span></div>}
                    {isLocked && <div><span className={`chip p-${r.period_status}`}>{r.period_status}</span></div>}
                  </td>
                  <td className="num">{peso(Number(r.amount))}</td>
                  <td className="actions">
                    {canEdit && r.active && !isLocked && (
                      <details className="row-edit">
                        <summary>Edit</summary>
                        <form action={updateDeduction} className="stack-sm">
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="back" value={backUrl} />
                          <label>Deduction type
                            <select name="type_id" required defaultValue={r.type_id}>
                              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                          </label>
                          <label>Amount (₱)<input type="number" name="amount" min="0.01" step="0.01" defaultValue={Number(r.amount)} required /></label>
                          <label>Remarks<input name="remarks" maxLength={300} defaultValue={r.remarks ?? ""} /></label>
                          <div className="inline">
                            <button type="submit">Save</button>
                          </div>
                        </form>
                        {r.recurring && (
                          <form action={removeDeduction}>
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="back" value={backUrl} />
                            <button type="submit" className="danger">Stop repeating</button>
                          </form>
                        )}
                      </details>
                    )}
                    {canEdit && !isLocked && !r.on_final && (
                      <DeleteDeduction id={r.id} back={backUrl} what={`${r.type} ₱${Number(r.amount).toLocaleString("en-PH", { minimumFractionDigits: 2 })} for ${r.employee}`} />
                    )}
                    {(isLocked || r.on_final) && (
                      <span className="muted small-note" title="It is on a finalized payroll. Reopen that payroll to delete it, or stop a repeating deduction instead.">Locked</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.some((r) => r.active) && (
            <tfoot><tr><td colSpan={5}>Total{view ? ` for ${cutoffLabel(view)}` : " (active)"}{filtered ? " (filtered)" : ""}</td><td className="num">{peso(total)}</td><td></td></tr></tfoot>
          )}
        </table>
      </div>
    </>
  );
}
