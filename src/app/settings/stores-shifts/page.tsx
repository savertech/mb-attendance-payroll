import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { loadAutoMatchShift, saveAutoMatchShift } from "@/lib/attendance-settings";
import { FlashNotice } from "../../flash-notice";
import { DeleteRow } from "./delete-button";
import { ensureStoreBoardOrder } from "@/lib/store-board-order";
import { ensureShiftStores, loadShiftStores } from "@/lib/shift-stores";
import { ensureShiftNightDiff } from "@/lib/shift-night-diff";
import { ensureHalfDay, loadHalfDayRule, saveHalfDayRule } from "@/lib/half-day";

export const dynamic = "force-dynamic";

const back = (msg: string, err = false) => redirect(`/settings/stores-shifts?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const int = (v: FormDataEntryValue | null, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

async function saveStore(fd: FormData) {
  "use server";
  if (!(await currentAccount())) redirect("/login");
  const id = String(fd.get("id") ?? "");
  const code = String(fd.get("code") ?? "").trim().toUpperCase();
  const name = String(fd.get("name") ?? "").trim();
  const area = String(fd.get("area") ?? "").trim() || null;
  const grace = int(fd.get("grace_minutes"), 0, 120);
  const minOt = int(fd.get("min_overtime_minutes"), 0, 240);
  const active = fd.get("active") !== "0";
  const opt = (k: string) => (String(fd.get(k) ?? "").trim() === "" ? null : int(fd.get(k), 1, 99));
  const boardRow = opt("board_row"), boardPos = opt("board_position");
  if (!/^[A-Z0-9-]{1,10}$/.test(code) || !name) back("Store needs a short code (letters/numbers) and a name.", true);
  if (grace === null || minOt === null) back("Grace and minimum OT must be whole minutes.", true);
  for (const k of ["board_row", "board_position"]) {
    if (String(fd.get(k) ?? "").trim() !== "" && opt(k) === null) back("Row and Position must be whole numbers from 1 to 99, or left empty.", true);
  }
  await ensureStoreBoardOrder();
  try {
    if (/^[0-9a-f-]{36}$/i.test(id)) {
      await sql`update stores set code = ${code}, name = ${name}, area = ${area}, grace_minutes = ${grace}, min_overtime_minutes = ${minOt}, active = ${active}, board_row = ${boardRow}, board_position = ${boardPos} where id = ${id}`;
    } else {
      await sql`insert into stores (code, name, area, grace_minutes, min_overtime_minutes, board_row, board_position) values (${code}, ${name}, ${area}, ${grace}, ${minOt}, ${boardRow}, ${boardPos})`;
    }
  } catch (e) {
    if ((e as { code?: string }).code === "23505") back(`Store code ${code} is already used.`, true);
    throw e;
  }
  revalidatePath("/");
  back("Store saved.");
}

async function saveShift(fd: FormData) {
  "use server";
  if (!(await currentAccount())) redirect("/login");
  const id = String(fd.get("id") ?? "");
  const name = String(fd.get("name") ?? "").trim();
  const start = String(fd.get("start_time") ?? ""), end = String(fd.get("end_time") ?? "");
  const brk = int(fd.get("break_minutes"), 0, 240);
  const active = fd.get("active") !== "0";
  if (!name || !time.test(start) || !time.test(end) || brk === null) back("Shift needs a name, start and end time, and break minutes.", true);
  if (start === end) back("Start and end time can't be the same.", true);
  // Night differential: off unless ticked. The ₱ per hour is kept even when unticked, so it comes back when ticked again.
  const nightDiff = fd.get("night_diff") === "on";
  const ndRaw = String(fd.get("night_diff_rate") ?? "").trim();
  const ndRate = ndRaw === "" ? 0 : Number(ndRaw);
  if (!Number.isFinite(ndRate) || ndRate < 0 || ndRate > 100000) back("Night differential amount must be a peso amount per hour (0 or more).", true);
  if (nightDiff && !(ndRate > 0)) back("Night differential is ticked: enter the amount per hour (more than ₱0).", true);
  await ensureShiftNightDiff();
  const halfDay = fd.get("half_day") === "on";
  await ensureHalfDay();
  const picked = fd.getAll("store_ids").map(String).filter((v) => /^[0-9a-f-]{36}$/i.test(v));
  await ensureShiftStores();
  const storeIds = picked.length
    ? (await sql<{ id: string }[]>`select id from stores where id = any(${picked}::uuid[])`).map((r) => r.id)
    : [];
  await sql.begin(async (tx) => {
    let shiftId = id;
    if (/^[0-9a-f-]{36}$/i.test(id)) {
      await tx`update shifts set name = ${name}, start_time = ${start}, end_time = ${end}, break_minutes = ${brk}, active = ${active}, night_diff = ${nightDiff}, night_diff_rate = ${ndRate}, half_day = ${halfDay} where id = ${id}`;
    } else {
      [{ id: shiftId }] = await tx<{ id: string }[]>`insert into shifts (name, start_time, end_time, break_minutes, night_diff, night_diff_rate, half_day) values (${name}, ${start}, ${end}, ${brk}, ${nightDiff}, ${ndRate}, ${halfDay}) returning id`;
    }
    await tx`delete from shift_stores where shift_id = ${shiftId}`;
    if (storeIds.length) {
      await tx`insert into shift_stores ${tx(storeIds.map((store_id) => ({ shift_id: shiftId, store_id })))}`;
    }
  });
  revalidatePath("/schedule");
  const nd = (nightDiff ? ` Night differential ₱${ndRate.toFixed(2)}/hour.` : "") + (halfDay ? " Half-day rule on." : "");
  back(`Shift saved${storeIds.length ? ` for ${storeIds.length} store${storeIds.length === 1 ? "" : "s"}` : " for all stores"}.${nd} Changes apply to payroll computed from now on: recompute draft payrolls.`);
}

async function saveHalfDay(fd: FormData) {
  "use server";
  const me = await currentAccount();
  if (!me) redirect("/login");
  const late = Number(fd.get("half_day_late_minutes"));
  const undertime = Number(fd.get("half_day_undertime_minutes"));
  const timeIn = String(fd.get("half_day_time_in") ?? "");
  const timeOut = String(fd.get("half_day_time_out") ?? "");
  if (!Number.isInteger(late) || late < 1 || late > 720) back("Half-day rule: late minutes must be a whole number from 1 to 720.", true);
  if (!Number.isInteger(undertime) || undertime < 1 || undertime > 720) back("Half-day rule: undertime minutes must be a whole number from 1 to 720.", true);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeIn)) back("Half-day rule: enter the half-day time in.", true);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeOut)) back("Half-day rule: enter the undertime half-day time out.", true);
  await saveHalfDayRule({ lateMinutes: late, undertimeMinutes: undertime, timeIn, timeOut }, me.id);
  revalidatePath("/");
  back(`Half-day rule saved: late more than ${late} minutes = half day from ${fmt12(timeIn)}; undertime more than ${undertime} minutes with a time out from ${fmt12(timeOut)} on = half day until ${fmt12(timeOut)}. Recompute draft payrolls to apply it.`);
}

/** "13:00" → "1:00 PM". */
function fmt12(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

async function saveAutoMatch(fd: FormData) {
  "use server";
  const me = await currentAccount();
  if (!me) redirect("/login");
  const on = fd.get("auto_match_shift") === "on";
  await saveAutoMatchShift(on, me.id);
  revalidatePath("/");
  back(on
    ? "Switch to the matching shift is ON. Recompute any draft payroll to apply it."
    : "Switch to the matching shift is OFF. Recompute any draft payroll to apply it.");
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  const isAdmin = me?.role === "admin";
  await ensureStoreBoardOrder();
  const stores = await sql<{ id: string; code: string; name: string; area: string | null; grace_minutes: number; min_overtime_minutes: number; active: boolean; board_row: number | null; board_position: number | null; staff: number }[]>`
    select s.*, (select count(*)::int from employees e where e.store_id = s.id and e.active) as staff from stores s
    order by s.active desc, s.board_row nulls last, s.board_position nulls last, s.name`;
  await ensureShiftNightDiff();
  const halfDayRule = await loadHalfDayRule();
  const shifts = await sql<{ id: string; name: string; start_time: string; end_time: string; break_minutes: number; active: boolean; night_diff: boolean; night_diff_rate: string; half_day: boolean; staff: number }[]>`
    select sh.id, sh.name, to_char(sh.start_time, 'HH24:MI') as start_time, to_char(sh.end_time, 'HH24:MI') as end_time, sh.break_minutes, sh.active,
           sh.night_diff, sh.night_diff_rate::text, sh.half_day,
           (select count(*)::int from employees e where e.shift_id = sh.id and e.active) as staff
    from shifts sh order by sh.active desc, sh.start_time`;
  const shiftStores = await loadShiftStores();
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const pickable = stores.filter((s) => s.active);

  const autoMatch = await loadAutoMatchShift();
  const storeRow = (s?: (typeof stores)[number]) => (
    <div className="row-with-delete" key={s?.id ?? "new"}>
    <form action={saveStore} className="inline row-form">
      {s && <input type="hidden" name="id" value={s.id} />}
      <input name="code" defaultValue={s?.code} placeholder="Code" className="xs" required aria-label="Store code" />
      <input name="name" defaultValue={s?.name} placeholder="Store name" required aria-label="Store name" />
      <input name="area" defaultValue={s?.area ?? ""} placeholder="Area / city" aria-label="Area" />
      <label className="mini">Grace<input name="grace_minutes" type="number" min={0} max={120} defaultValue={s?.grace_minutes ?? 15} className="xs" /></label>
      <label className="mini">Min OT<input name="min_overtime_minutes" type="number" min={0} max={240} defaultValue={s?.min_overtime_minutes ?? 30} className="xs" /></label>
      <label className="mini" title="Dashboard row: 1 = top row">Row<input name="board_row" type="number" min={1} max={99} defaultValue={s?.board_row ?? ""} placeholder="–" className="xs" /></label>
      <label className="mini" title="Place in the row, counted left to right: 1 = leftmost">Position<input name="board_position" type="number" min={1} max={99} defaultValue={s?.board_position ?? ""} placeholder="–" className="xs" /></label>
      {s && <select name="active" defaultValue={s.active ? "1" : "0"} aria-label="Status"><option value="1">Open</option><option value="0">Closed</option></select>}
      <button type="submit" className={s ? "secondary" : ""}>{s ? "Save" : "Add store"}</button>
      {s && <span className="muted">{s.staff} staff</span>}
    </form>
    {s && isAdmin && <DeleteRow kind="store" id={s.id} name={s.name} />}
    </div>
  );
  // Stores the shift applies to. None ticked = all stores. Closed stores still show if already ticked.
  const storePicker = (ticked: string[]) => {
    const names = ticked.map((id) => storeName.get(id)).filter(Boolean) as string[];
    const label = names.length === 0 ? "All stores" : names.length <= 2 ? names.join(", ") : `${names.length} stores`;
    const choices = [...pickable, ...stores.filter((s) => !s.active && ticked.includes(s.id))];
    return (
      <details className="store-pick">
        <summary title={names.join(", ") || "All stores"}>Stores: <b>{label}</b></summary>
        <div className="store-pick-panel">
          <p className="muted">Tick the stores that use this shift. Leave all unticked to use it at every store.</p>
          {choices.map((st) => (
            <label key={st.id} className="check">
              <input type="checkbox" name="store_ids" value={st.id} defaultChecked={ticked.includes(st.id)} />
              <span>{st.name}{!st.active && " (closed)"}</span>
            </label>
          ))}
        </div>
      </details>
    );
  };
  const shiftRow = (s?: (typeof shifts)[number]) => (
    <div className="row-with-delete" key={s?.id ?? "new"}>
    <form action={saveShift} className="inline row-form">
      {s && <input type="hidden" name="id" value={s.id} />}
      <input name="name" defaultValue={s?.name} placeholder="Shift name" required aria-label="Shift name" />
      <label className="mini">Start<input name="start_time" type="time" defaultValue={s?.start_time ?? "08:00"} required /></label>
      <label className="mini">End<input name="end_time" type="time" defaultValue={s?.end_time ?? "17:00"} required /></label>
      <label className="mini">Break (min)<input name="break_minutes" type="number" min={0} max={240} defaultValue={s?.break_minutes ?? 60} className="xs" /></label>
      {storePicker(s ? (shiftStores.get(s.id) ?? []) : [])}
      <label className="mini nd-check" title="Pay night differential for hours worked on this shift between 10 PM and 6 AM">
        <input type="checkbox" name="night_diff" defaultChecked={s?.night_diff ?? false} />Night differential
      </label>
      <label className="mini" title="Night differential amount in pesos per whole hour">₱/hour<input name="night_diff_rate" type="number" min={0} step="0.01" defaultValue={s && Number(s.night_diff_rate) > 0 ? Number(s.night_diff_rate).toFixed(2) : ""} placeholder="0.00" className="xs" /></label>
      <label className="mini nd-check" title={`Half-day rule (bottom of this box): late more than ${halfDayRule.lateMinutes} minutes = half day from ${fmt12(halfDayRule.timeIn)}; undertime more than ${halfDayRule.undertimeMinutes ?? 210} minutes with a time out from ${fmt12(halfDayRule.timeOut ?? "12:00")} on = half day; half the rate per day`}>
        <input type="checkbox" name="half_day" defaultChecked={s?.half_day ?? false} />Half-day rule
      </label>
      {s && <select name="active" defaultValue={s.active ? "1" : "0"} aria-label="Status"><option value="1">In use</option><option value="0">Retired</option></select>}
      <button type="submit" className={s ? "secondary" : ""}>{s ? "Save" : "Add shift"}</button>
      {s && <span className="muted">{s.staff} staff</span>}
    </form>
    {s && isAdmin && <DeleteRow kind="shift" id={s.id} name={s.name} />}
    </div>
  );

  return (
    <>
      {sp.msg && <FlashNotice text={sp.msg} kind="success" />}
      {sp.error && <FlashNotice text={sp.error} kind="error" />}
      <section className="card stack">
        <h2>Stores</h2>
        <p className="muted">Grace = minutes late before it counts as late. Min OT = shortest overtime that counts.
          Row and Position set where the store's card sits on the dashboard: Row 1 is the top row, and Position counts left to right
          (1 = leftmost). Each row starts on a new line. If a row has more cards than fit across the screen, the extra cards wrap
          to the next line. Stores with no Row go at the bottom, in name order.</p>
        {stores.map((s) => storeRow(s))}
        <h3>New store</h3>
        {storeRow()}
      </section>
      <section className="card stack">
        <h2>Shifts</h2>
        <p className="muted">An end time earlier than the start time means the shift ends the next day (night shift).
          Stores = where the shift is used: the Schedule page only offers a store the shifts ticked for it.
          A shift with no stores ticked is used at all stores. Press Save after changing the ticks.</p>
        {shifts.map((s) => shiftRow(s))}
        <h3>New shift</h3>
        {shiftRow()}
        <p className="muted footnote">* Night differential counts work from <b>10:00 PM to 6:00 AM</b>. It only applies to shifts with
          {" "}<b>Night differential</b> ticked above. Pay is that shift&apos;s ₱/hour times the whole night hours worked inside the shift.
          Partial hours don&apos;t count (under 60 minutes pays nothing, 90 minutes = 1 hour), and overtime gets no night differential.</p>
        <h3>Half-day rule</h3>
        <form action={saveHalfDay} className="stack-sm">
          <p className="muted">Applies only to shifts with <b>Half-day rule</b> ticked above (tick it, then press that shift&apos;s Save).</p>
          <ol className="half-day-rules">
            <li>Any late more than{" "}
              <input name="half_day_late_minutes" type="number" min={1} max={720} step={1} defaultValue={halfDayRule.lateMinutes} className="xs" aria-label="Late minutes for a half day" required />
              {" "}minutes (from the shift start) is a half day of work.</li>
            <li>Undertime more than{" "}
              <input name="half_day_undertime_minutes" type="number" min={1} max={720} step={1} defaultValue={halfDayRule.undertimeMinutes ?? 210} className="xs" aria-label="Undertime minutes for a half day" required />
              {" "}minutes (before the shift end) is considered half day of work.</li>
            <li>Half-day time in is{" "}
              <input name="half_day_time_in" type="time" defaultValue={halfDayRule.timeIn} aria-label="Half-day time in" required />.
              The late half day (rule 1) runs from this time to the shift&apos;s normal end time.</li>
            <li>Undertime half-day time out is{" "}
              <input name="half_day_time_out" type="time" defaultValue={halfDayRule.timeOut ?? "12:00"} aria-label="Undertime half-day time out" required />
              {" "}onwards. The undertime half day (rule 2) runs from the shift start to this time.</li>
            <li>A half day gets half of the rate per day.</li>
          </ol>
          <p className="muted">Late, undertime and overtime still count against the half-day schedule: with a 1:00 PM half-day time in,
            a time in at 1:20 PM is 20 minutes late (the store&apos;s grace minutes still apply), leaving before the shift end is undertime,
            and time after it is overtime. Undertime half day: on an 8:00 AM to 5:00 PM shift with a 12:00 PM half-day time out, a time out
            from 12:00 PM to 1:29 PM is a half day with no undertime (late still counts from 8:00 AM); a time out before 12:00 PM is a normal
            day with undertime to the shift end. If both rules match, the late rule wins. A half day counts as 0.5 day worked. Each rule is
            skipped on a shift whose hours don&apos;t include its half-day time (for example a night shift).</p>
          <div><button type="submit">Save rule</button></div>
        </form>
      </section>
      <section className="card stack">
        <h2>Shift changes on the day</h2>
        <form action={saveAutoMatch} className="stack-sm">
          <label className="check auto-match">
            <input type="checkbox" name="auto_match_shift" defaultChecked={autoMatch} />
            <span><b>Switch to the matching shift automatically</b></span>
          </label>
          <p className="muted">
            When someone clearly works a different shift than scheduled (for example rostered Opening but clocks in and out at Closing
            times), count that day against the shift their time in and out match, instead of marking them late with overtime. It only
            switches when their times are at least {90} minutes off their scheduled shift and another shift in use fits clearly better.
            Day offs are not changed. Applies to the dashboard and reports right away, and to payroll when it is recomputed.
          </p>
          <div><button type="submit">Save</button></div>
        </form>
      </section>
    </>
  );
}
