import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import { loadEmploymentStatuses } from "@/lib/employment-status";
import { ensureSeparationDates } from "@/lib/separation";
import { TableSearch } from "../../table-search";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { can } from "@/lib/permissions";
import { ensureHolidayPayTable, suggestedHolidayPay } from "@/lib/holiday-pay";
import { fmtTime, peso } from "../../format";
import { BulkBar, SelectAll } from "../overtime/bulk";
import { FlashNotice } from "../../flash-notice";

export const dynamic = "force-dynamic";

const PAGE = "/payroll/holiday-pay";
const FORM_ID = "holiday-form";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND: Record<string, string> = { regular_holiday: "Regular holiday", special: "Special day", double_holiday: "Double holiday" };
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Same form pattern as Overtime: a row's button sends one="approve:<key>", the bulk bar sends bulk + ticked "sel". */
async function decide(fd: FormData) {
  "use server";
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
  // Role Access "Approve/Reject Holiday Pay", checked on the server too.
  if (!(await can(me, "holiday.decide"))) {
    const b = String(fd.get("back") ?? PAGE);
    redirect(`${b}${b.includes("?") ? "&" : "?"}msg=${encodeURIComponent("Not applied: your account is not allowed to approve or reject holiday pay.")}&err=1`);
  }
  let decision: string, keys: string[];
  const one = fd.get("one");
  if (one) {
    const s = String(one), i = s.indexOf(":");
    decision = s.slice(0, i); keys = [s.slice(i + 1)];
  } else {
    decision = String(fd.get("bulk") ?? ""); keys = fd.getAll("sel").map(String);
  }
  if (decision !== "approve" && decision !== "reject" && decision !== "undo") redirect(PAGE);
  const items = [...new Set(keys)].map((k) => { const [employeeId, date] = k.split("|"); return { employeeId, date }; })
    .filter((x) => UUID.test(x.employeeId ?? "") && /^\d{4}-\d{2}-\d{2}$/.test(x.date ?? ""));
  const back = String(fd.get("back") ?? PAGE);
  const go = (m: string, err = false): never =>
    redirect(`${back}${back.includes("?") ? "&" : "?"}msg=${encodeURIComponent(m)}${err ? "&err=1" : ""}`);
  if (items.length === 0) go("Not applied: nothing was selected.", true);
  // Amount: the one typed for all selected rows, or each row's own box. Holiday pay is never filled in automatically.
  const bulkAmount = String(fd.get("bulk_amount") ?? "").trim();
  const amountOf = (k: string) => {
    const raw = one ? String(fd.get(`a:${k}`) ?? "") : bulkAmount || String(fd.get(`a:${k}`) ?? "");
    const n = Math.round(Number(raw) * 100) / 100;
    return raw.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
  };
  if (decision === "approve") {
    const missing = items.filter((x) => amountOf(`${x.employeeId}|${x.date}`) === null);
    if (missing.length) {
      // Nothing is saved when any row lacks an amount; name the rows so staff can fill them in.
      const names = await sql<{ id: string; name: string }[]>`
        select id::text, first_name || ' ' || last_name as name from employees where id = any(${missing.map((x) => x.employeeId)}::uuid[])`;
      const byId = new Map(names.map((n) => [n.id, n.name]));
      const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });
      go(missing.length <= 3
        ? `Not applied: no amount for ${missing.map((x) => `${byId.get(x.employeeId) ?? "Unknown"} (${short(x.date)})`).join(", ")}.`
        : `Not applied: ${missing.length} rows have no holiday pay amount.`, true);
    }
  }
  await ensureHolidayPayTable();
  await sql.begin(async (tx) => {
    for (const x of items) {
      if (decision === "undo") {
        await tx`delete from holiday_pay_approvals where employee_id = ${x.employeeId}::uuid and work_date = ${x.date}::date`;
      } else {
        const amount = decision === "approve" ? amountOf(`${x.employeeId}|${x.date}`)! : 0;
        await tx`
          insert into holiday_pay_approvals (employee_id, work_date, status, amount, decided_at, decided_by)
          values (${x.employeeId}::uuid, ${x.date}::date, ${decision === "approve" ? "approved" : "rejected"}, ${amount}, now(), ${me.id})
          on conflict (employee_id, work_date) do update set status = excluded.status, amount = excluded.amount, decided_at = now(), decided_by = excluded.decided_by`;
      }
    }
  });
  revalidatePath(PAGE);
  const verb = decision === "approve" ? "Approved" : decision === "reject" ? "Rejected" : "Reset";
  go(`${verb} holiday pay for ${items.length} ${items.length === 1 ? "day" : "days"}. Recompute payroll to apply.`);
}

type Row = {
  employee_id: string; work_date: string; name: string; employee_no: string; store: string; holiday: string; kind: string;
  att: string; time_in: Date | null; time_out: Date | null; status: string | null; amount: string | null;
  rate_type: string; emp_rate: string; hours_per_day: string; hol_rate: string | null; rate_kind: string;
};

export default async function HolidayPay({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; show?: string; day?: string; store?: string; emp?: string }> }) {
  const { msg, err, show, day: dayParam, store: storeParam, emp: empParam } = await searchParams;
  const storeId = UUID.test(storeParam ?? "") ? storeParam! : "";
  const all = show === "all";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(dayParam ?? "") ? dayParam! : "";
  const statuses = await loadEmploymentStatuses();
  const emp = empParam === "none" || statuses.includes(empParam ?? "") ? empParam! : "";
  const qs = new URLSearchParams({ ...(all ? { show: "all" } : {}), ...(day ? { day } : {}), ...(storeId ? { store: storeId } : {}), ...(emp ? { emp } : {}) }).toString();
  const here = qs ? `${PAGE}?${qs}` : PAGE;
  await ensureHolidayPayTable();
  await ensureSeparationDates();
  const allowed = await can(await currentAccount(), "holiday.decide");
  // Rows appear after a payroll compute fills attendance_days: holidays worked, and regular/double holidays not worked on a work day.
  const listed = await sql<Row[]>`
    select a.employee_id, a.work_date::text, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store,
           h.name as holiday, h.kind, a.status as att, a.time_in, a.time_out, d.status, d.amount::text,
           e.rate_type, e.rate::text as emp_rate,
           -- Hours per day as payroll uses them: that day's shift paid hours, else the profile value, else 8.
           (case when a.scheduled_minutes > 0 then a.scheduled_minutes / 60.0
                 when sh.id is not null then (extract(epoch from (sh.end_time - sh.start_time)) / 60
                                + case when sh.end_time <= sh.start_time then 1440 else 0 end - sh.break_minutes) / 60
                 when e.hours_per_day > 0 then e.hours_per_day
                 else 8 end)::text as hours_per_day,
           h.rate::text as hol_rate, h.rate_kind
    from attendance_days a
    join employees e on e.id = a.employee_id left join shifts sh on sh.id = e.shift_id join stores s on s.id = a.store_id
    join lateral (select name, kind, rate, rate_kind from holidays h where h.holiday_date = a.work_date and (h.store_id is null or h.store_id = a.store_id)
                  order by case kind when 'double_holiday' then 0 when 'regular_holiday' then 1 else 2 end limit 1) h on true
    left join holiday_pay_approvals d on d.employee_id = a.employee_id and d.work_date = a.work_date
    where a.work_date >= current_date - 60
      -- Finalized payrolls are closed; only days still open to change are listed.
      and not exists (select 1 from payroll_periods p where p.status <> 'draft' and a.work_date between p.period_start and p.period_end)
      and (a.status = 'present' or (a.status = 'absent' and h.kind <> 'special'))
      -- Separated employees: only days up to their separation date.
      and (e.active or a.work_date <= e.separated_on)
      ${all ? sql`` : sql`and d.status is null`}
      ${storeId ? sql`and a.store_id = ${storeId}::uuid` : sql``}
      ${emp === "none" ? sql`and e.employment_status is null` : emp ? sql`and e.employment_status = ${emp}` : sql``}
    order by a.work_date desc, s.name, e.last_name`;

  const stores = await sql<{ id: string; name: string }[]>`select id::text, name from stores order by name`;
  // The Holiday picker lists only holidays that have rows on this page (with the other filters applied), newest first.
  const days = [...new Map(listed.map((x) => [x.work_date, { d: x.work_date, name: x.holiday, kind: x.kind }])).values()];
  const rows = day ? listed.filter((x) => x.work_date === day) : listed;

  return (
    <>
      <p className="muted">
        No holiday rate is applied automatically. Enter the holiday pay amount for each employee (or tick several and enter one
        amount for all of them), then approve. A holiday with a rate in Settings → Holidays fills the box in for you; check it and approve. Until then the day is paid as a regular day. The list fills in after a payroll
        is computed. Recompute payroll after deciding.
      </p>
      {msg && <FlashNotice text={msg} seconds={10} kind={err ? "error" : "success"} />}
      {/* key: remount on every filter change, or the dropdowns keep their old choice after Clear (defaultValue only applies on mount). */}
      <form key={here} className="toolbar no-print" method="get">
        <label>Holiday
          <select name="day" defaultValue={day}>
            <option value="">All holidays</option>
            {day && !days.some((h) => h.d === day) && <option value={day}>{fmtDate(day)}</option>}
            {days.map((h) => <option key={h.d} value={h.d}>{fmtDate(h.d)} · {h.name} ({KIND[h.kind] ?? h.kind}) · {listed.filter((x) => x.work_date === h.d).length}</option>)}
          </select>
        </label>
        <label>Show
          <select name="show" defaultValue={all ? "all" : ""}>
            <option value="">Waiting only</option>
            <option value="all">Approved and rejected too</option>
          </select>
        </label>
        <label>Store
          <select name="store" defaultValue={storeId}>
            <option value="">All stores</option>
            {stores.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
          </select>
        </label>
        <label>Employment
          <select name="emp" defaultValue={emp}>
            <option value="">All</option>
            {statuses.map((x) => <option key={x} value={x}>{x}</option>)}
            <option value="none">Not set</option>
          </select>
        </label>
        <button type="submit" className="secondary">Show</button>
        {(day || storeId || emp) && (
          <Link className="link" href={all ? `${PAGE}?show=all` : PAGE}>Clear</Link>
        )}
      </form>
      {!allowed && <p className="notice">Your account can view holiday pay but not approve or reject it (Settings → Accounts → Role Access).</p>}
      {rows.length > 0 && allowed && (
        <BulkBar formId={FORM_ID}>
          <label className="mini">Amount for selected (₱)
            <input form={FORM_ID} type="number" name="bulk_amount" min="0.01" step="0.01" className="small" placeholder="optional" />
          </label>
        </BulkBar>
      )}
      {/* Live search like the payroll period page; rows it hides are unticked so bulk actions never reach them. */}
      {rows.length > 0 && <TableSearch key={here} tableId="holiday-table" placeholder="Search employee name or ID" />}
      <form id={FORM_ID} action={decide} noValidate>
        <input type="hidden" name="back" value={here} />
        <div className="table-wrap">
          <table className="ot-table" id="holiday-table">
            <thead>
              <tr>
                <th className="check">{rows.length > 0 && allowed && <SelectAll formId={FORM_ID} />}</th>
                <th>Date</th><th>Holiday</th><th>Employee</th><th>Store</th><th>Worked</th><th>Holiday pay (₱)</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={7} className="muted">{storeId || emp ? "No employees match these filters." : all ? "No holiday pay in the last 60 days." : "Nothing waiting for approval."}</td></tr>}
              {rows.map((r) => {
                const k = `${r.employee_id}|${r.work_date}`;
                return (
                  <tr key={k} data-search={`${r.name} ${r.employee_no}`.toLowerCase()}>
                    <td className="check">{allowed && <input type="checkbox" name="sel" value={k} aria-label={`Select ${r.name} ${r.work_date}`} />}</td>
                    <td>{fmtDate(r.work_date)}</td>
                    <td>{r.holiday}<div className="muted">{KIND[r.kind] ?? r.kind}</div></td>
                    <td><span className="emp-name">{r.name}</span> <span className="muted">{r.employee_no}</span></td>
                    <td>{r.store}</td>
                    <td>{r.att === "present" ? `${fmtTime(r.time_in)} – ${fmtTime(r.time_out)}` : <span className="muted">Not worked (holiday pay)</span>}</td>
                    <td>
                      {!allowed && (r.status ? <span className={`chip p-${r.status}`}>{r.status}{r.status === "approved" && r.amount ? ` ${peso(Number(r.amount))}` : ""}</span> : <span className="chip p-pending">waiting</span>)}
                      {allowed && <span className="inline">
                        <input type="number" name={`a:${k}`} min="0.01" step="0.01" className="small" aria-label="Holiday pay amount"
                          defaultValue={r.status === "approved" && r.amount ? Number(r.amount)
                            : suggestedHolidayPay({ rate: r.hol_rate, rate_kind: r.rate_kind }, { rate_type: r.rate_type, rate: r.emp_rate, hours_per_day: r.hours_per_day }) ?? undefined}
                          placeholder="Amount" />
                        <button name="one" value={`approve:${k}`} type="submit">Approve</button>
                        <button name="one" value={`reject:${k}`} type="submit" className="secondary">Reject</button>
                        {r.status && <><span className={`chip p-${r.status}`}>{r.status}{r.status === "approved" && r.amount ? ` ${peso(Number(r.amount))}` : ""}</span><button name="one" value={`undo:${k}`} type="submit" className="link-button">Undo</button></>}
                      </span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </form>
    </>
  );
}
