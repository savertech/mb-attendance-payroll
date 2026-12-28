import Link from "next/link";
import type { CSSProperties } from "react";
import { FilterForm } from "../filter-form";
import { CleanUrl } from "../clean-url";
import { FlashNotice } from "../flash-notice";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { ensureHolidayPayTable } from "@/lib/holiday-pay";
import { currentAccount, scheduleStores } from "@/lib/accounts";
import { addDays, isDate, mondayOf, weekDates } from "@/lib/week";
import { manilaDate } from "@/lib/attendance";
import { loadShiftStores, shiftAppliesTo } from "@/lib/shift-stores";
import { PrintButton } from "../payroll/[id]/payslip/[employeeId]/print-button";
import { ShiftLegend, ShiftOption, ShiftTimesProvider, ShiftTimesSwitch } from "./shift-times";

export const dynamic = "force-dynamic";

const uuid = /^[0-9a-f-]{36}$/i;
// Light pastel backgrounds, one per shift; dark text stays easy to read on all of them.
const SHIFT_COLORS = ["#dbeafe", "#fde2c4", "#e9d5ff", "#d1fae5", "#fce7f3", "#fef9c3", "#cffafe", "#e0e7ff", "#ffe4e6", "#ecfccb"];
const DAY_OFF_COLOR = "#eceff3";
/** A CSS string literal; everything but plain letters, digits and spaces is escaped, so any shift name is safe. */
const cssString = (text: string) => `"${text.replace(/[^a-z0-9 ]/giu, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"`;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

async function allowedStore(storeId: string, week: string, fd: FormData) {
  const me = await currentAccount();
  if (!me) redirect("/login");
  const back = (error: string) => {
    const q = new URLSearchParams();
    if (uuid.test(storeId)) q.set("store", storeId);
    if (isDate(week)) q.set("week", week);
    q.set("error", error);
    return `/schedule?${q}`;
  };
  if (!uuid.test(storeId)) {
    // Logged so a refused save can be traced on the server (the page itself only shows the message).
    console.warn(`[schedule] refused: no valid store in the form (account ${me.username}, store_id=${JSON.stringify(storeId)}, ${[...fd.keys()].length} fields)`);
    redirect(back("The schedule could not tell which store it was for, so nothing was saved. Open the store again and save once more."));
  }
  const allowed = await scheduleStores(me);
  if (allowed && !allowed.includes(storeId)) {
    console.warn(`[schedule] refused: account ${me.username} (${me.role}) is not set up for store ${storeId}`);
    redirect(back("Your account isn't set up to schedule that store. Ask an admin to add it on the Accounts page."));
  }
  return me;
}

async function save(fd: FormData) {
  "use server";
  const storeId = String(fd.get("store_id"));
  const week = String(fd.get("week"));
  const me = await allowedStore(storeId, week, fd);
  if (!isDate(week)) redirect("/schedule");
  const dates = new Set(weekDates(mondayOf(week)));
  const emps = new Set((await sql<{ id: string }[]>`select id from employees where store_id = ${storeId} and active`).map((e) => e.id));
  const limits = await loadShiftStores();
  const shifts = new Set((await sql<{ id: string }[]>`select id from shifts`).map((s) => s.id).filter((id) => shiftAppliesTo(limits, id, storeId)));
  let changed = 0;
  await sql.begin(async (tx) => {
    for (const [k, raw] of fd.entries()) {
      const m = /^c_([0-9a-f-]{36})_(\d{4}-\d{2}-\d{2})$/i.exec(k);
      if (!m || !emps.has(m[1]) || !dates.has(m[2])) continue;
      const v = String(raw), prev = String(fd.get(`p_${m[1]}_${m[2]}`) ?? "");
      if (v === prev) continue;
      changed++;
      if (v === "") {
        await tx`delete from schedule_overrides where employee_id = ${m[1]} and work_date = ${m[2]}`;
      } else if (v === "off" || shifts.has(v)) {
        const shift = v === "off" ? null : v;
        await tx`
          insert into schedule_overrides (employee_id, work_date, shift_id, updated_by, updated_at)
          values (${m[1]}, ${m[2]}, ${shift}, ${me.username}, now())
          on conflict (employee_id, work_date) do update set shift_id = excluded.shift_id, updated_by = excluded.updated_by, updated_at = now()`;
      }
    }
  });
  redirect(`/schedule?store=${storeId}&week=${week}&msg=${encodeURIComponent(changed ? `Schedule saved (${changed} change${changed === 1 ? "" : "s"}).` : "No changes.")}`);
}

async function copyLastWeek(fd: FormData) {
  "use server";
  const storeId = String(fd.get("store_id"));
  const week = String(fd.get("week"));
  const me = await allowedStore(storeId, week, fd);
  if (!isDate(week)) redirect("/schedule");
  const monday = mondayOf(week);
  const res = await sql.begin(async (tx) => {
    await tx`
      delete from schedule_overrides o using employees e
      where o.employee_id = e.id and e.store_id = ${storeId} and o.work_date between ${monday} and ${addDays(monday, 6)}`;
    return tx`
      insert into schedule_overrides (employee_id, work_date, shift_id, updated_by, updated_at)
      select o.employee_id, o.work_date + 7, o.shift_id, ${me.username}, now()
      from schedule_overrides o join employees e on e.id = o.employee_id
      where e.store_id = ${storeId} and e.active and o.work_date between ${addDays(monday, -7)} and ${addDays(monday, -1)}
      returning 1`;
  });
  redirect(`/schedule?store=${storeId}&week=${week}&msg=${encodeURIComponent(`Copied ${res.length} entries from last week.`)}`);
}

export default async function Schedule({ searchParams }: { searchParams: Promise<{ store?: string; week?: string; msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me) redirect("/login");
  const allowed = await scheduleStores(me);
  const stores = await sql<{ id: string; name: string }[]>`
    select id, name from stores where active ${allowed ? sql`and id = any(${allowed}::uuid[])` : sql``} order by name`;
  if (stores.length === 0) {
    return <><div className="head"><h1>Schedule</h1></div><p className="notice">No stores are assigned to your account yet. Ask an admin to add your stores on the Accounts page.</p></>;
  }
  const store = stores.find((s) => s.id === sp.store) ?? stores[0];
  const today = manilaDate(new Date());
  const monday = mondayOf(isDate(sp.week) ? sp.week : today);
  const dates = weekDates(monday);

  const shifts = await sql<{ id: string; name: string; start_time: string; end_time: string }[]>`
    select id, name, to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time
    from shifts where active order by start_time`;
  const limits = await loadShiftStores();
  // Shifts offered in this store's drop-downs: only those that apply to the store (Settings → Stores & Shifts).
  const storeShifts = shifts.filter((s) => shiftAppliesTo(limits, s.id, store.id));
  const emps = await sql<{ id: string; name: string; position: string | null; shift_id: string | null; rest_days: number[] }[]>`
    select id, last_name || ', ' || first_name as name, position, shift_id, rest_days
    from employees where store_id = ${store.id} and active order by last_name, first_name`;
  const ids = emps.map((e) => e.id);
  const overrides = ids.length
    ? await sql<{ employee_id: string; work_date: string; shift_id: string | null }[]>`
        select employee_id, work_date::text, shift_id from schedule_overrides
        where employee_id = any(${ids}::uuid[]) and work_date between ${dates[0]} and ${dates[6]}`
    : [];
  await ensureHolidayPayTable(); // adds holidays.show_on_calendar on older databases
  const holidays = await sql<{ holiday_date: string; name: string }[]>`
    select holiday_date::text, name from holidays where holiday_date between ${dates[0]} and ${dates[6]} and (store_id is null or store_id = ${store.id})
      and show_on_calendar`;
  const shiftName = new Map(shifts.map((s) => [s.id, s.name]));
  const shiftLabel = (id: string | null) => (id ? `${shiftName.get(id) ?? "Shift"}` : "Day off");
  const ov = new Map(overrides.map((o) => [`${o.employee_id}_${o.work_date}`, o.shift_id]));
  // Each shift gets its own light colour (by its place in the full shift list, so it is the same in every store).
  const shiftColor = new Map(shifts.map((s, i) => [s.id, SHIFT_COLORS[i % SHIFT_COLORS.length]]));
  const colorOf = (id: string | null) => (id ? shiftColor.get(id) ?? DAY_OFF_COLOR : DAY_OFF_COLOR);
  // The drop-down takes the colour of the option picked; this also updates live when the choice changes.
  const colorCss = [
    ...shifts.map((s) => `.roster select:has(option[value="${s.id}"]:checked){background-color:${colorOf(s.id)}}`),
    `.roster select:has(option[value="off"]:checked){background-color:${DAY_OFF_COLOR}}`,
    `.roster select:has(option[value=""]:checked){background-color:var(--default-bg)}`,
    // Phones held sideways show only the short name over each drop-down (see .roster td.cell::after in globals.css).
    ...shifts.map((s) => `.roster td.cell:has(option[value="${s.id}"]:checked){--short:${cssString(s.name)}}`),
    `.roster td.cell:has(option[value="off"]:checked){--short:"Off"}`,
    `.roster td.cell:has(option[value=""]:checked){--short:attr(data-default)}`,
  ].join("\n");

  // Effective schedule for counts and colouring.
  const effective = (e: (typeof emps)[number], d: string): string | null => {
    const k = `${e.id}_${d}`;
    if (ov.has(k)) return ov.get(k)!;
    return e.rest_days.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) ? null : e.shift_id;
  };
  const counts = dates.map((d) => {
    const c = new Map<string, number>();
    for (const e of emps) {
      const s = effective(e, d);
      if (s) c.set(s, (c.get(s) ?? 0) + 1);
    }
    return c;
  });
  const fmt = (d: string) => {
    const x = new Date(`${d}T00:00:00Z`);
    return `${DAY[x.getUTCDay()]} ${x.toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" })}`;
  };
  // Times for the legend: every shift this store can pick, plus any other shift already on this week's roster.
  const legend = shifts
    .filter((s) => storeShifts.includes(s) || counts.some((c) => c.has(s.id)))
    .map((s) => ({ id: s.id, name: s.name, times: `${s.start_time}–${s.end_time}`, color: colorOf(s.id) }));
  const q = (week: string) => `/schedule?store=${store.id}&week=${week}`;

  return (
    <>
      <div className="head no-print">
        <h1>Schedule</h1>
        <span className="muted">Pick a shift or Day off for each person. “Default” follows the employee&apos;s usual shift and rest days.</span>
      </div>
      <h1 className="print-only">{store.name} schedule, week of {fmt(dates[0])}</h1>
      <CleanUrl />
      {sp.msg && <div className="no-print"><FlashNotice text={sp.msg} kind="success" seconds={10} /></div>}
      {sp.error && <div className="no-print"><FlashNotice text={sp.error} kind="error" seconds={15} /></div>}
      <div className="toolbar no-print">
        <FilterForm className="inline">
          <select name="store" defaultValue={store.id} aria-label="Store">{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input type="hidden" name="week" value={monday} />
          <button type="submit" className="secondary">Show</button>
        </FilterForm>
        <Link className="button-secondary" href={q(addDays(monday, -7))}>← Previous week</Link>
        <b>{fmt(dates[0])} – {fmt(dates[6])}</b>
        <Link className="button-secondary" href={q(addDays(monday, 7))}>Next week →</Link>
        {monday !== mondayOf(today) && <Link className="link" href={q(mondayOf(today))}>This week</Link>}
        <form action={copyLastWeek} className="inline">
          <input type="hidden" name="store_id" value={store.id} /><input type="hidden" name="week" value={monday} />
          <button type="submit" className="secondary">Copy last week</button>
        </form>
        <PrintButton />
      </div>

      {emps.length === 0 ? <p className="notice">No active employees in this store.</p> : (
        <ShiftTimesProvider key={`${store.id}_${monday}`}>
        <div className="roster-options no-print">
          <ShiftTimesSwitch />
          <span className="muted">Turn off to show shift names only, for a screenshot to send to employees.</span>
        </div>
        <form action={save}>
          <style>{colorCss}</style>
          <input type="hidden" name="store_id" value={store.id} /><input type="hidden" name="week" value={monday} />
          <div className="table-wrap">
            <table className="roster freeze-first">
              <thead>
                <tr>
                  <th>Employee</th>
                  {dates.map((d) => {
                    const h = holidays.find((x) => x.holiday_date === d);
                    return <th key={d} className={d === today ? "today" : ""}>{fmt(d).split(" ").map((part, i) => <span key={i} className={i === 1 ? "month" : undefined}>{i ? ` ${part}` : part}</span>)}{h && <div className="holiday" title={h.name}>{h.name}</div>}</th>;
                  })}
                </tr>
              </thead>
              <tbody>
                {emps.map((e) => (
                  <tr key={e.id}>
                    <td>{e.name}{e.position && <div className="muted">{e.position}</div>}</td>
                    {dates.map((d) => {
                      const k = `${e.id}_${d}`;
                      const cur = ov.has(k) ? (ov.get(k) ?? "off") : "";
                      const eff = effective(e, d);
                      const defaultOff = e.rest_days.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || !e.shift_id;
                      return (
                        <td key={d} className={`cell ${eff ? "work" : "off"} ${cur ? "changed" : ""}`}
                          data-default={defaultOff ? "Off" : shiftLabel(e.shift_id)} data-saved={shiftLabel(cur && cur !== "off" ? cur : null)}>
                          <input type="hidden" name={`p_${k}`} value={cur} />
                          <select name={`c_${k}`} defaultValue={cur} aria-label={`${e.name} ${d}`} className="no-print"
                            style={{ "--default-bg": colorOf(defaultOff ? null : e.shift_id) } as CSSProperties}>
                            <option value="" style={{ backgroundColor: colorOf(defaultOff ? null : e.shift_id) }}>Default ({defaultOff ? "Day off" : shiftLabel(e.shift_id)})</option>
                            {storeShifts.map((s) => <ShiftOption key={s.id} id={s.id} name={s.name} times={`${s.start_time}–${s.end_time}`} color={colorOf(s.id)} />)}
                            {cur && cur !== "off" && !storeShifts.some((s) => s.id === cur) && (
                              <option value={cur} style={{ backgroundColor: colorOf(cur) }}>{shiftLabel(cur)} (not set for this store)</option>
                            )}
                            <option value="off" style={{ backgroundColor: DAY_OFF_COLOR }}>Day off</option>
                          </select>
                          <span className="print-only">{shiftLabel(eff)}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>On duty</td>
                  {counts.map((c, i) => (
                    <td key={i}>{shifts.filter((s) => c.get(s.id)).map((s) => <div key={s.id}><span className="shift-dot" style={{ backgroundColor: colorOf(s.id) }} />{s.name}: {c.get(s.id)}</div>)}{c.size === 0 && "—"}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          <ShiftLegend shifts={legend} />
          <div className="toolbar no-print" style={{ marginTop: 12 }}>
            <button type="submit">Save schedule</button>
            <span className="muted">Highlighted cells differ from the employee&apos;s default. If payroll for these dates was already computed, recompute it.</span>
          </div>
        </form>
        </ShiftTimesProvider>
      )}
    </>
  );
}
