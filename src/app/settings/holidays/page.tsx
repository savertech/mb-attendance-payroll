import Link from "next/link";
import { FilterForm } from "../../filter-form";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { manilaDate } from "@/lib/attendance";
import { ensureHolidayPayTable } from "@/lib/holiday-pay";
import { FlashNotice } from "../../flash-notice";
import { DeleteHoliday } from "./delete-button";

export const dynamic = "force-dynamic";

const PAGE = "/settings/holidays";
const KINDS = [
  { v: "regular_holiday", l: "Regular holiday" },
  { v: "special", l: "Special day" },
  { v: "double_holiday", l: "Double holiday" },
];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

async function canEdit() {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
}
function back(fd: FormData, msg: string, err = false): never {
  const year = String(fd.get("year") ?? "");
  redirect(`${PAGE}?${/^\d{4}$/.test(year) ? `year=${year}&` : ""}${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
}
const refresh = () => { revalidatePath(PAGE); revalidatePath("/schedule"); revalidatePath("/payroll", "layout"); };

function readForm(fd: FormData) {
  const date = String(fd.get("holiday_date") ?? "");
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const kind = String(fd.get("kind") ?? "");
  const store = String(fd.get("store_id") ?? "");
  const rawRate = String(fd.get("rate") ?? "").trim();
  const rateKind = fd.get("rate_kind") === "percent" ? "percent" : "amount";
  const show = fd.get("show_on_calendar") === "on";
  if (!DATE.test(date)) back(fd, "Not saved: pick the holiday date.", true);
  if (!name) back(fd, "Not saved: enter the holiday name.", true);
  if (!KINDS.some((k) => k.v === kind)) back(fd, "Not saved: pick the holiday type.", true);
  let rate: number | null = null;
  if (rawRate !== "") {
    rate = Math.round(Number(rawRate) * 100) / 100;
    if (!Number.isFinite(rate) || rate < 0 || (rateKind === "percent" && rate > 1000)) back(fd, "Not saved: the rate must be a positive number.", true);
  }
  return { date, name, kind, storeId: UUID.test(store) ? store : null, rate, rateKind, show };
}

async function saveHoliday(fd: FormData) {
  "use server";
  await canEdit();
  await ensureHolidayPayTable();
  const h = readForm(fd);
  const oldDate = String(fd.get("old_date") ?? ""), oldName = String(fd.get("old_name") ?? "");
  const editing = DATE.test(oldDate) && oldName !== "";
  try {
    if (editing) {
      const r = await sql`
        update holidays set holiday_date = ${h.date}, name = ${h.name}, kind = ${h.kind}, store_id = ${h.storeId},
          rate = ${h.rate}, rate_kind = ${h.rateKind}, show_on_calendar = ${h.show}
        where holiday_date = ${oldDate} and name = ${oldName}`;
      if (r.count === 0) back(fd, "Not saved: that holiday no longer exists.", true);
    } else {
      await sql`
        insert into holidays (holiday_date, name, kind, store_id, rate, rate_kind, show_on_calendar)
        values (${h.date}, ${h.name}, ${h.kind}, ${h.storeId}, ${h.rate}, ${h.rateKind}, ${h.show})`;
    }
  } catch (e) {
    if ((e as { code?: string }).code === "23505") back(fd, `Not saved: ${h.name} on ${fmtDate(h.date)} already exists.`, true);
    throw e;
  }
  refresh();
  back(fd, `${editing ? "Saved" : "Added"} ${h.name} (${fmtDate(h.date)}). Recompute any draft payroll that covers it.`);
}

async function deleteHoliday(fd: FormData) {
  "use server";
  await canEdit();
  const date = String(fd.get("old_date") ?? ""), name = String(fd.get("old_name") ?? "");
  if (!DATE.test(date)) back(fd, "Not deleted: unknown holiday.", true);
  const [locked] = await sql<{ n: number }[]>`
    select count(*)::int as n from payroll_periods where status <> 'draft' and ${date}::date between period_start and period_end`;
  if (locked.n > 0) back(fd, `Not deleted: ${name} is in a finalized payroll. Reopen that payroll first.`, true);
  await sql`delete from holidays where holiday_date = ${date} and name = ${name}`;
  refresh();
  back(fd, `Deleted ${name} (${fmtDate(date)}). Recompute any draft payroll that covers it.`);
}

type Holiday = { holiday_date: string; name: string; kind: string; store_id: string | null; rate: string | null; rate_kind: string; show_on_calendar: boolean };

export default async function HolidaySettings({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string; year?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/");
  await ensureHolidayPayTable();
  const thisYear = Number(manilaDate(new Date()).slice(0, 4));
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : thisYear;
  const [rows, stores, years] = await Promise.all([
    sql<Holiday[]>`
      select holiday_date::text, name, kind, store_id, rate::text, rate_kind, show_on_calendar from holidays
      where extract(year from holiday_date) = ${year} order by holiday_date, name`,
    sql<{ id: string; name: string }[]>`select id, name from stores order by active desc, name`,
    sql<{ y: number }[]>`select distinct extract(year from holiday_date)::int as y from holidays order by 1`,
  ]);
  const yearList = [...new Set([...years.map((y) => y.y), thisYear, thisYear + 1, year])].sort();

  const holidayForm = (h?: Holiday) => (
    <div className="row-with-delete" key={h ? `${h.holiday_date}|${h.name}` : "new"}>
      <form action={saveHoliday} className="inline row-form holiday-form">
        <input type="hidden" name="year" value={year} />
        {h && <><input type="hidden" name="old_date" value={h.holiday_date} /><input type="hidden" name="old_name" value={h.name} /></>}
        <label className="mini"><span className="sr-only">Date</span><input type="date" name="holiday_date" defaultValue={h?.holiday_date} required /></label>
        <label className="mini"><span className="sr-only">Name</span><input name="name" defaultValue={h?.name} required maxLength={80} placeholder="e.g. Rizal Day" /></label>
        <label className="mini"><span className="sr-only">Type</span>
          <select name="kind" defaultValue={h?.kind ?? "regular_holiday"}>{KINDS.map((k) => <option key={k.v} value={k.v}>{k.l}</option>)}</select>
        </label>
        <label className="mini"><span className="sr-only">Stores</span>
          <select name="store_id" defaultValue={h?.store_id ?? ""}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name} only</option>)}
          </select>
        </label>
        <label className="mini"><span className="sr-only">Rate</span>
          <span className="inline">
            <input type="number" name="rate" min="0" step="0.01" className="small" defaultValue={h?.rate ? Number(h.rate) : undefined} placeholder="None" />
            <select name="rate_kind" defaultValue={h?.rate_kind ?? "amount"} aria-label="Rate type">
              <option value="amount">₱ per day</option>
              <option value="percent">% of daily pay</option>
            </select>
          </span>
        </label>
        <label className="check mini-check">
          <input type="checkbox" name="show_on_calendar" defaultChecked={h ? h.show_on_calendar : true} /> On calendars
        </label>
        <button type="submit" className={h ? "secondary" : ""}>{h ? "Save" : "Add holiday"}</button>
      </form>
      {h && <DeleteHoliday action={deleteHoliday} date={h.holiday_date} name={h.name} />}
    </div>
  );

  return (
    <>
      {sp.msg && <FlashNotice text={sp.msg} kind="success" />}
      {sp.error && <FlashNotice text={sp.error} kind="error" />}
      <section className="card stack">
        <div className="head">
          <h2>Holidays</h2>
          <FilterForm className="inline">
            <select name="year" defaultValue={String(year)} aria-label="Year">{yearList.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            <button type="submit" className="secondary">Show</button>
          </FilterForm>
        </div>
        <p className="muted">
          The rate is only a suggestion: it fills in the amount box on <Link className="link" href="/payroll/holiday-pay">Payroll → Holiday pay</Link>,
          where payroll staff can change it and must still approve it. Use a peso amount per day, or a percent of each employee&apos;s daily pay
          (for example 100 adds one extra day&apos;s pay, 30 adds 30%). Leave it empty for no suggestion. <b>On calendars</b> shows the
          holiday on the Schedule and on the payroll cut-off page.
        </p>
        {rows.length === 0 && <p className="muted">No holidays in {year} yet. Add one below.</p>}
        {rows.length > 0 && <div className="holiday-head muted" aria-hidden="true"><span>Date</span><span>Name</span><span>Type</span><span>Stores</span><span>Rate (suggested holiday pay)</span></div>}
        {rows.map((h) => holidayForm(h))}
        <h3>New holiday</h3>
        <div className="holiday-head muted" aria-hidden="true"><span>Date</span><span>Name</span><span>Type</span><span>Stores</span><span>Rate (suggested holiday pay)</span></div>
        {holidayForm()}
      </section>
    </>
  );
}
