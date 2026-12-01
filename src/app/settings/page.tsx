import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";

export const dynamic = "force-dynamic";

const back = (msg: string, err = false) => redirect(`/settings?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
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
  if (!/^[A-Z0-9-]{1,10}$/.test(code) || !name) back("Store needs a short code (letters/numbers) and a name.", true);
  if (grace === null || minOt === null) back("Grace and minimum OT must be whole minutes.", true);
  try {
    if (/^[0-9a-f-]{36}$/i.test(id)) {
      await sql`update stores set code = ${code}, name = ${name}, area = ${area}, grace_minutes = ${grace}, min_overtime_minutes = ${minOt}, active = ${active} where id = ${id}`;
    } else {
      await sql`insert into stores (code, name, area, grace_minutes, min_overtime_minutes) values (${code}, ${name}, ${area}, ${grace}, ${minOt})`;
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
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    await sql`update shifts set name = ${name}, start_time = ${start}, end_time = ${end}, break_minutes = ${brk}, active = ${active} where id = ${id}`;
  } else {
    await sql`insert into shifts (name, start_time, end_time, break_minutes) values (${name}, ${start}, ${end}, ${brk})`;
  }
  back("Shift saved. Changes apply to payroll computed from now on.");
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const stores = await sql<{ id: string; code: string; name: string; area: string | null; grace_minutes: number; min_overtime_minutes: number; active: boolean; staff: number }[]>`
    select s.*, (select count(*)::int from employees e where e.store_id = s.id and e.active) as staff from stores s order by s.active desc, s.name`;
  const shifts = await sql<{ id: string; name: string; start_time: string; end_time: string; break_minutes: number; active: boolean; staff: number }[]>`
    select sh.id, sh.name, to_char(sh.start_time, 'HH24:MI') as start_time, to_char(sh.end_time, 'HH24:MI') as end_time, sh.break_minutes, sh.active,
           (select count(*)::int from employees e where e.shift_id = sh.id and e.active) as staff
    from shifts sh order by sh.active desc, sh.start_time`;

  const storeRow = (s?: (typeof stores)[number]) => (
    <form action={saveStore} className="inline row-form" key={s?.id ?? "new"}>
      {s && <input type="hidden" name="id" value={s.id} />}
      <input name="code" defaultValue={s?.code} placeholder="Code" className="xs" required aria-label="Store code" />
      <input name="name" defaultValue={s?.name} placeholder="Store name" required aria-label="Store name" />
      <input name="area" defaultValue={s?.area ?? ""} placeholder="Area / city" aria-label="Area" />
      <label className="mini">Grace<input name="grace_minutes" type="number" min={0} max={120} defaultValue={s?.grace_minutes ?? 15} className="xs" /></label>
      <label className="mini">Min OT<input name="min_overtime_minutes" type="number" min={0} max={240} defaultValue={s?.min_overtime_minutes ?? 30} className="xs" /></label>
      {s && <select name="active" defaultValue={s.active ? "1" : "0"} aria-label="Status"><option value="1">Open</option><option value="0">Closed</option></select>}
      <button type="submit" className={s ? "secondary" : ""}>{s ? "Save" : "Add store"}</button>
      {s && <span className="muted">{s.staff} staff</span>}
    </form>
  );
  const shiftRow = (s?: (typeof shifts)[number]) => (
    <form action={saveShift} className="inline row-form" key={s?.id ?? "new"}>
      {s && <input type="hidden" name="id" value={s.id} />}
      <input name="name" defaultValue={s?.name} placeholder="Shift name" required aria-label="Shift name" />
      <label className="mini">Start<input name="start_time" type="time" defaultValue={s?.start_time ?? "08:00"} required /></label>
      <label className="mini">End<input name="end_time" type="time" defaultValue={s?.end_time ?? "17:00"} required /></label>
      <label className="mini">Break (min)<input name="break_minutes" type="number" min={0} max={240} defaultValue={s?.break_minutes ?? 60} className="xs" /></label>
      {s && <select name="active" defaultValue={s.active ? "1" : "0"} aria-label="Status"><option value="1">In use</option><option value="0">Retired</option></select>}
      <button type="submit" className={s ? "secondary" : ""}>{s ? "Save" : "Add shift"}</button>
      {s && <span className="muted">{s.staff} staff</span>}
    </form>
  );

  return (
    <>
      <div className="head"><h1>Stores &amp; shifts</h1></div>
      {sp.msg && <p className="notice">{sp.msg}</p>}
      {sp.error && <p className="notice error">{sp.error}</p>}
      <section className="card stack">
        <h2>Stores</h2>
        <p className="muted">Grace = minutes late before it counts as late. Min OT = shortest overtime that counts.</p>
        {stores.map((s) => storeRow(s))}
        <h3>New store</h3>
        {storeRow()}
      </section>
      <section className="card stack">
        <h2>Shifts</h2>
        <p className="muted">An end time earlier than the start time means the shift ends the next day (night shift).</p>
        {shifts.map((s) => shiftRow(s))}
        <h3>New shift</h3>
        {shiftRow()}
      </section>
    </>
  );
}
