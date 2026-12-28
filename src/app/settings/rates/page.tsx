import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { ensureOvertimeRates, ensurePayRates, OT_UNIT_LABEL } from "@/lib/pay-rates";
import { FlashNotice } from "../../flash-notice";
import { StorePicker } from "../accounts/store-picker";
import { ensureLateRates, ensureUndertimeRates } from "@/lib/late-rates";

export const dynamic = "force-dynamic";

const PAGE = "/settings/rates";
const UUID = /^[0-9a-f-]{36}$/i;
const back = (msg: string, err = false): never => redirect(`${PAGE}?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
const peso = (n: number) => `₱${n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

async function canEdit() {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
}

function readRate(fd: FormData) {
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const basis = String(fd.get("basis") ?? "");
  const amount = Math.round(Number(fd.get("amount")) * 100) / 100;
  if (!name) back("Enter a name for the rate.", true);
  if (basis !== "daily" && basis !== "hourly") back("Choose Daily or Hourly.", true);
  if (!(amount > 0) || amount > 100000) back("Enter an amount greater than 0.", true);
  const ot = String(fd.get("overtime_rate_id") ?? "");
  if (ot && !UUID.test(ot)) back("Choose an overtime rate.", true);
  return { name, basis, amount, overtime_rate_id: ot || null };
}

async function saveRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensureOvertimeRates();
  const id = String(fd.get("id") ?? "");
  const r = readRate(fd);
  if (r.overtime_rate_id && !(await sql`select 1 from overtime_rates where id = ${r.overtime_rate_id}`).length) back("That overtime rate was deleted. Choose another.", true);
  const [dup] = await sql<{ id: string }[]>`select id from pay_rates where lower(name) = lower(${r.name}) and id::text <> ${id}`;
  if (dup) back(`There is already a rate called ${r.name}.`, true);
  let msg: string;
  if (UUID.test(id)) {
    const [old] = await sql<{ basis: string; amount: string; ot: string | null }[]>`select basis, amount::text, overtime_rate_id::text as ot from pay_rates where id = ${id}`;
    if (!old) back("Rate not found.", true);
    const updated = await sql.begin(async (tx) => {
      await tx`update pay_rates set name = ${r.name}, basis = ${r.basis}, amount = ${r.amount}, overtime_rate_id = ${r.overtime_rate_id} where id = ${id}`;
      // Everyone on this rate follows it. Draft payrolls then show "Payroll needs to be recomputed"; finalized ones never change.
      const res = await tx`update employees set rate_type = ${r.basis}, rate = ${r.amount}, updated_at = now()
                           where pay_rate_id = ${id} and (rate_type <> ${r.basis} or rate <> ${r.amount})`;
      return res.count;
    });
    const otChanged = (old.ot ?? null) !== r.overtime_rate_id;
    msg = `Saved ${r.name}.` + (updated ? ` Updated the pay of ${plural(updated, "employee")} on this rate.` : "") +
      (updated || otChanged ? " Recompute any draft payroll." : "");
  } else {
    await sql`insert into pay_rates (name, basis, amount, overtime_rate_id) values (${r.name}, ${r.basis}, ${r.amount}, ${r.overtime_rate_id})`;
    msg = `Added ${r.name}.`;
  }
  revalidatePath(PAGE);
  revalidatePath("/employees");
  back(msg);
}

async function deleteRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensurePayRates();
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back("Rate not found.", true);
  const [t] = await sql<{ name: string; used: number }[]>`
    select r.name, (select count(*)::int from employees e where e.pay_rate_id = r.id) as used from pay_rates r where r.id = ${id}`;
  if (!t) back("Rate not found.", true);
  if (t.used > 0) back(`${t.name} is used by ${plural(t.used, "employee")}, so it can't be deleted. Move them to another rate first, or rename it.`, true);
  await sql`delete from pay_rates where id = ${id}`;
  revalidatePath(PAGE);
  back(`Deleted ${t.name}.`);
}

// ---------- Overtime rates ----------

function readOtRate(fd: FormData) {
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const unit = String(fd.get("unit") ?? "");
  const amount = Math.round(Number(fd.get("amount")) * 100) / 100;
  if (!name) back("Enter a name for the overtime rate.", true);
  if (unit !== "hour" && unit !== "30min") back("Choose per hour or per 30 minutes.", true);
  if (!(amount > 0) || amount > 100000) back("Enter an overtime amount greater than 0.", true);
  return { name, unit, amount };
}

async function saveOtRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensureOvertimeRates();
  const id = String(fd.get("id") ?? "");
  const r = readOtRate(fd);
  const [dup] = await sql<{ id: string }[]>`select id from overtime_rates where lower(name) = lower(${r.name}) and id::text <> ${id}`;
  if (dup) back(`There is already an overtime rate called ${r.name}.`, true);
  let msg: string;
  if (UUID.test(id)) {
    const res = await sql`update overtime_rates set name = ${r.name}, unit = ${r.unit}, amount = ${r.amount} where id = ${id}`;
    if (!res.count) back("Overtime rate not found.", true);
    msg = `Saved ${r.name}. Recompute any draft payroll with overtime.`;
  } else {
    await sql`insert into overtime_rates (name, unit, amount) values (${r.name}, ${r.unit}, ${r.amount})`;
    msg = `Added ${r.name}. Link it to Rate types above.`;
  }
  revalidatePath(PAGE);
  back(msg);
}

async function deleteOtRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensureOvertimeRates();
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back("Overtime rate not found.", true);
  const [t] = await sql<{ name: string; rates: number; emps: number }[]>`
    select r.name, (select count(*)::int from pay_rates p where p.overtime_rate_id = r.id) as rates,
           (select count(*)::int from employees e where e.pay_rate_id is null and e.overtime_rate_id = r.id) as emps
    from overtime_rates r where r.id = ${id}`;
  if (!t) back("Overtime rate not found.", true);
  if (t.rates + t.emps > 0) back(`${t.name} is linked to ${[t.rates && plural(t.rates, "Rate type"), t.emps && plural(t.emps, "employee with a custom amount")].filter(Boolean).join(" and ")}, so it can't be deleted. Change those first.`, true);
  await sql`delete from overtime_rates where id = ${id}`;
  revalidatePath(PAGE);
  back(`Deleted ${t.name}.`);
}

// ---------- Late Rate Deduction ----------

async function saveLateRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensureLateRates();
  const id = String(fd.get("id") ?? "");
  const editing = UUID.test(id);
  const amount = Math.round(Number(fd.get("amount")) * 100) / 100;
  if (!(amount > 0) || amount > 10000) back("Enter a late deduction per minute greater than 0.", true);
  const all = fd.get("all_stores") === "1";
  const picked = all ? [] : fd.getAll("store_ids").map(String).filter((v) => UUID.test(v));
  const storeIds = picked.length ? (await sql<{ id: string }[]>`select id from stores where id = any(${picked}::uuid[])`).map((r) => r.id) : [];
  if (!all && storeIds.length === 0) back("Tick the stores this late rate applies to, or All stores.", true);
  // A store can only have one late rate, so a store already in another entry is refused.
  if (all) {
    const [other] = await sql`select 1 from late_rates where all_stores and id::text <> ${id}`;
    if (other) back("Another late rate already applies to All stores. Edit that one instead.", true);
  } else {
    const clash = await sql<{ name: string; amount: string }[]>`
      select st.name, r.amount_per_minute::text as amount from late_rate_stores ls join stores st on st.id = ls.store_id join late_rates r on r.id = ls.late_rate_id
      where ls.store_id = any(${storeIds}::uuid[]) and ls.late_rate_id::text <> ${id} order by st.name`;
    if (clash.length) back(`${clash.map((c) => `${c.name} (${peso(Number(c.amount))}/min)`).join(", ")} already ${clash.length === 1 ? "has" : "have"} a late rate. A store can have only one: untick it there first.`, true);
  }
  await sql.begin(async (tx) => {
    let rateId = id;
    if (editing) {
      const res = await tx`update late_rates set amount_per_minute = ${amount}, all_stores = ${all} where id = ${id}`;
      if (!res.count) back("Late rate not found.", true);
      await tx`delete from late_rate_stores where late_rate_id = ${id}`;
    } else {
      [{ id: rateId }] = await tx<{ id: string }[]>`insert into late_rates (amount_per_minute, all_stores) values (${amount}, ${all}) returning id`;
    }
    if (storeIds.length) await tx`insert into late_rate_stores ${tx(storeIds.map((store_id) => ({ store_id, late_rate_id: rateId })))}`;
  });
  revalidatePath(PAGE);
  back(`${editing ? "Saved" : "Added"} late rate ${peso(amount)} per minute for ${all ? "all stores" : plural(storeIds.length, "store")}. Recompute any draft payroll.`);
}

async function deleteLateRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensureLateRates();
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back("Late rate not found.", true);
  const res = await sql`delete from late_rates where id = ${id}`;
  if (!res.count) back("Late rate not found.", true);
  revalidatePath(PAGE);
  back("Deleted the late rate. Those stores go back to the usual late formula. Recompute any draft payroll.");
}

// ---------- Undertime Rate Deduction ----------

const UT_UNIT_LABEL = { minute: "per minute", hour: "per hour" } as const;

async function saveUtRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensureUndertimeRates();
  const id = String(fd.get("id") ?? "");
  const editing = UUID.test(id);
  const unit = String(fd.get("unit") ?? "");
  if (unit !== "minute" && unit !== "hour") back("Choose per minute or per hour for the undertime rate.", true);
  const amount = Math.round(Number(fd.get("amount")) * 100) / 100;
  if (!(amount > 0) || amount > 100000) back("Enter an undertime amount greater than 0.", true);
  const all = fd.get("all_stores") === "1";
  const picked = all ? [] : fd.getAll("store_ids").map(String).filter((v) => UUID.test(v));
  const storeIds = picked.length ? (await sql<{ id: string }[]>`select id from stores where id = any(${picked}::uuid[])`).map((r) => r.id) : [];
  if (!all && storeIds.length === 0) back("Tick the stores this undertime rate applies to, or All stores.", true);
  // A store can only have one undertime rate, so a store already in another entry is refused.
  if (all) {
    const [other] = await sql`select 1 from undertime_rates where all_stores and id::text <> ${id}`;
    if (other) back("Another undertime rate already applies to All stores. Edit that one instead.", true);
  } else {
    const clash = await sql<{ name: string; unit: "minute" | "hour"; amount: string }[]>`
      select st.name, r.unit, r.amount::text from undertime_rate_stores us join stores st on st.id = us.store_id join undertime_rates r on r.id = us.undertime_rate_id
      where us.store_id = any(${storeIds}::uuid[]) and us.undertime_rate_id::text <> ${id} order by st.name`;
    if (clash.length) back(`${clash.map((c) => `${c.name} (${peso(Number(c.amount))} ${UT_UNIT_LABEL[c.unit]})`).join(", ")} already ${clash.length === 1 ? "has" : "have"} an undertime rate. A store can have only one: untick it there first.`, true);
  }
  await sql.begin(async (tx) => {
    let rateId = id;
    if (editing) {
      const res = await tx`update undertime_rates set unit = ${unit}, amount = ${amount}, all_stores = ${all} where id = ${id}`;
      if (!res.count) back("Undertime rate not found.", true);
      await tx`delete from undertime_rate_stores where undertime_rate_id = ${id}`;
    } else {
      [{ id: rateId }] = await tx<{ id: string }[]>`insert into undertime_rates (unit, amount, all_stores) values (${unit}, ${amount}, ${all}) returning id`;
    }
    if (storeIds.length) await tx`insert into undertime_rate_stores ${tx(storeIds.map((store_id) => ({ store_id, undertime_rate_id: rateId })))}`;
  });
  revalidatePath(PAGE);
  back(`${editing ? "Saved" : "Added"} undertime rate ${peso(amount)} ${UT_UNIT_LABEL[unit as "minute" | "hour"]} for ${all ? "all stores" : plural(storeIds.length, "store")}. Recompute any draft payroll.`);
}

async function deleteUtRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensureUndertimeRates();
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back("Undertime rate not found.", true);
  const res = await sql`delete from undertime_rates where id = ${id}`;
  if (!res.count) back("Undertime rate not found.", true);
  revalidatePath(PAGE);
  back("Deleted the undertime rate. Those stores go back to the usual undertime formula. Recompute any draft payroll.");
}

export default async function Rates({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/");
  await ensureOvertimeRates();
  const rates = await sql<{ id: string; name: string; basis: string; amount: string; overtime_rate_id: string | null; used: number }[]>`
    select r.id, r.name, r.basis, r.amount::text, r.overtime_rate_id::text, (select count(*)::int from employees e where e.pay_rate_id = r.id) as used
    from pay_rates r order by r.name`;
  const otRates = await sql<{ id: string; name: string; unit: "hour" | "30min"; amount: string; rates: number; emps: number }[]>`
    select r.id, r.name, r.unit, r.amount::text,
           (select count(*)::int from pay_rates p where p.overtime_rate_id = r.id) as rates,
           (select count(*)::int from employees e where e.pay_rate_id is null and e.overtime_rate_id = r.id) as emps
    from overtime_rates r order by r.name`;
  await ensureLateRates();
  const stores = await sql<{ id: string; name: string; active: boolean }[]>`select id, name, active from stores order by name`;
  const lateRates = await sql<{ id: string; amount: string; all_stores: boolean; store_ids: string[] }[]>`
    select r.id, r.amount_per_minute::text as amount, r.all_stores,
           coalesce(array_agg(ls.store_id::text) filter (where ls.store_id is not null), '{}') as store_ids
    from late_rates r left join late_rate_stores ls on ls.late_rate_id = r.id
    group by r.id order by r.all_stores, r.amount_per_minute, r.created_at`;
  const storeName = new Map(stores.map((st) => [st.id, st.name]));
  const allEntry = lateRates.find((r) => r.all_stores);
  // For one entry's picker: stores in other entries are greyed out, and "All stores" if another entry has it.
  const takenFor = (entryId: string | null) => {
    const t: Record<string, string> = {};
    for (const r of lateRates) if (r.id !== entryId) for (const sid of r.store_ids) t[sid] = `has ${peso(Number(r.amount))}/min`;
    return t;
  };
  const pickerStores = (ticked: string[]) => stores.filter((st) => st.active || ticked.includes(st.id));
  const coveredByAll = allEntry ? stores.filter((st) => st.active && !lateRates.some((r) => r.store_ids.includes(st.id))).length : 0;
  const noLateRate = allEntry ? [] : stores.filter((st) => st.active && !lateRates.some((r) => r.store_ids.includes(st.id)));
  await ensureUndertimeRates();
  const utRates = await sql<{ id: string; unit: "minute" | "hour"; amount: string; all_stores: boolean; store_ids: string[] }[]>`
    select r.id, r.unit, r.amount::text, r.all_stores,
           coalesce(array_agg(us.store_id::text) filter (where us.store_id is not null), '{}') as store_ids
    from undertime_rates r left join undertime_rate_stores us on us.undertime_rate_id = r.id
    group by r.id order by r.all_stores, r.unit, r.amount, r.created_at`;
  const utAll = utRates.find((r) => r.all_stores);
  const utTakenFor = (entryId: string | null) => {
    const t: Record<string, string> = {};
    for (const r of utRates) if (r.id !== entryId) for (const sid of r.store_ids) t[sid] = `has ${peso(Number(r.amount))} ${UT_UNIT_LABEL[r.unit]}`;
    return t;
  };
  const utCoveredByAll = utAll ? stores.filter((st) => st.active && !utRates.some((r) => r.store_ids.includes(st.id))).length : 0;
  const noUtRate = utAll ? [] : stores.filter((st) => st.active && !utRates.some((r) => r.store_ids.includes(st.id)));
  const utUnitSelect = (v = "minute") => (
    <select name="unit" defaultValue={v} aria-label="Undertime unit">
      <option value="minute">Per minute</option>
      <option value="hour">Per hour</option>
    </select>
  );
  const [{ custom }] = await sql<{ custom: number }[]>`select count(*)::int as custom from employees where pay_rate_id is null`;

  const basisSelect = (v = "daily") => (
    <select name="basis" defaultValue={v} aria-label="Pay basis">
      <option value="daily">Daily</option>
      <option value="hourly">Hourly</option>
    </select>
  );

  const otSelect = (v: string | null = null) => (
    <select name="overtime_rate_id" defaultValue={v ?? ""} aria-label="Overtime rate">
      <option value="">No overtime rate</option>
      {otRates.map((o) => <option key={o.id} value={o.id}>OT: {o.name} ({peso(Number(o.amount))} {OT_UNIT_LABEL[o.unit]})</option>)}
    </select>
  );

  const unitSelect = (v = "hour") => (
    <select name="unit" defaultValue={v} aria-label="Overtime unit">
      <option value="hour">Per hour</option>
      <option value="30min">Per 30 minutes</option>
    </select>
  );

  return (
    <>
      {sp.msg && <FlashNotice text={sp.msg} kind="success" />}
      {sp.error && <FlashNotice text={sp.error} kind="error" />}
      <section className="card stack">
        <h2>Rates</h2>
        <p className="muted">
          These are the choices in the Rate type box on each <Link className="link" href="/employees">employee&apos;s profile</Link>.
          Picking one fills in the employee&apos;s rate and gives them the rate&apos;s overtime rate
          (no overtime rate = their approved overtime is not paid). Changing a rate&apos;s amount or basis here changes the pay of every employee on it;
          draft payrolls will then ask to be recomputed, and finalized payrolls never change. A rate in use can&apos;t be deleted.
        </p>
        {custom > 0 && <p className="muted small-note">{plural(custom, "employee")} {custom === 1 ? "has" : "have"} a custom amount (not on any rate).</p>}
        {rates.length === 0 && <p className="muted">No rates yet. Add one below.</p>}
        {rates.map((t) => (
          <div className="type-row row-form" key={t.id}>
            <form action={saveRate} className="type-row">
              <input type="hidden" name="id" value={t.id} />
              <input name="name" defaultValue={t.name} required maxLength={60} aria-label="Rate name" />
              {basisSelect(t.basis)}
              <input name="amount" type="number" min="0.01" step="0.01" defaultValue={t.amount} required aria-label="Amount (₱)" style={{ width: "9em" }} />
              {otSelect(t.overtime_rate_id)}
              <button type="submit" className="secondary">Save</button>
            </form>
            <span className="muted">{peso(Number(t.amount))}/{t.basis === "daily" ? "day" : "hr"} · {t.used ? `Used by ${plural(t.used, "employee")}` : "Not used"}</span>
            {t.used === 0 && (
              <form action={deleteRate}>
                <input type="hidden" name="id" value={t.id} />
                <button type="submit" className="danger">Delete</button>
              </form>
            )}
          </div>
        ))}
        <h3>New rate</h3>
        <form action={saveRate} className="inline row-form">
          <input name="name" required maxLength={60} placeholder="e.g. Regular NCR" aria-label="New rate name" />
          {basisSelect()}
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Amount (₱)" aria-label="New rate amount (₱)" style={{ width: "9em" }} />
          {otSelect()}
          <button type="submit">Add rate</button>
        </form>
      </section>

      <section className="card stack">
        <h2>Overtime rates</h2>
        <p className="muted">
          Approved overtime on <Link className="link" href="/payroll/overtime">Payroll → Overtime</Link> is paid at a flat amount
          per hour or per 30 minutes, counting whole blocks only each day (e.g. 75 minutes at per 30 minutes = 2 blocks).
          No other overtime premium is added. Link an overtime rate to each Rate type above; employees on a custom amount
          pick theirs on their profile. After a change, recompute any draft payroll.
        </p>
        {otRates.length === 0 && <p className="muted">No overtime rates yet, so approved overtime is not paid. Add one below.</p>}
        {otRates.map((t) => (
          <div className="type-row row-form" key={t.id}>
            <form action={saveOtRate} className="type-row">
              <input type="hidden" name="id" value={t.id} />
              <input name="name" defaultValue={t.name} required maxLength={60} aria-label="Overtime rate name" />
              {unitSelect(t.unit)}
              <input name="amount" type="number" min="0.01" step="0.01" defaultValue={t.amount} required aria-label="Overtime amount (₱)" style={{ width: "9em" }} />
              <button type="submit" className="secondary">Save</button>
            </form>
            <span className="muted">
              {peso(Number(t.amount))} {OT_UNIT_LABEL[t.unit]}
              {t.rates ? ` · Linked to ${plural(t.rates, "Rate type")}` : ""}
              {t.emps ? ` · ${plural(t.emps, "custom-amount employee")}` : ""}
              {!t.rates && !t.emps ? " · Not linked" : ""}
            </span>
            {t.rates + t.emps === 0 && (
              <form action={deleteOtRate}>
                <input type="hidden" name="id" value={t.id} />
                <button type="submit" className="danger">Delete</button>
              </form>
            )}
          </div>
        ))}
        <h3>New overtime rate</h3>
        <form action={saveOtRate} className="inline row-form">
          <input name="name" required maxLength={60} placeholder="e.g. Regular OT" aria-label="New overtime rate name" />
          {unitSelect()}
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Amount (₱)" aria-label="New overtime amount (₱)" style={{ width: "9em" }} />
          <button type="submit">Add overtime rate</button>
        </form>
      </section>
      <section className="card stack">
        <h2>Late Rate Deduction</h2>
        <p className="muted">
          Set how much is deducted for each minute late, and the stores it applies to. Late still starts counting after the
          store&apos;s grace period (Settings → Stores &amp; Shifts), from the shift start. A store can be in only one late rate.
          &quot;All stores&quot; covers every store not ticked in another late rate, including stores added later.
          Stores with no late rate keep the usual formula: minutes late × (daily rate ÷ paid minutes of the shift), or hourly rate ÷ 60.
          Undertime has its own box below. A day&apos;s late and undertime never take more than that day&apos;s pay.
          After a change, recompute any draft payroll; finalized payrolls never change.
        </p>
        {lateRates.length === 0 && <p className="muted">No late rates yet, so every store uses the usual formula. Add one below.</p>}
        {lateRates.map((r) => (
          <div className="type-row row-form" key={r.id}>
            <form action={saveLateRate} className="type-row">
              <input type="hidden" name="id" value={r.id} />
              <label className="mini">₱ per minute late<input name="amount" type="number" min="0.01" step="0.01" defaultValue={r.amount} required style={{ width: "7em" }} /></label>
              <StorePicker key={`${r.id}-${r.amount}-${r.all_stores}-${r.store_ids.join(",")}`} stores={pickerStores(r.store_ids)} selected={r.store_ids} allStores={r.all_stores}
                label={`Stores for late rate ${peso(Number(r.amount))}`} allNote="(stores not in another late rate)"
                taken={takenFor(r.id)} allTaken={allEntry && allEntry.id !== r.id ? `(another late rate has it)` : undefined} />
              <button type="submit" className="secondary">Save</button>
            </form>
            <span className="muted">
              {peso(Number(r.amount))}/min · {r.all_stores
                ? `All other stores (${plural(coveredByAll, "store")} now)`
                : r.store_ids.map((sid) => storeName.get(sid) ?? "?").join(", ")}
            </span>
            <form action={deleteLateRate}>
              <input type="hidden" name="id" value={r.id} />
              <button type="submit" className="danger">Delete</button>
            </form>
          </div>
        ))}
        {lateRates.length > 0 && noLateRate.length > 0 && (
          <p className="muted small-note">No late rate (usual formula): {noLateRate.map((st) => st.name).join(", ")}.</p>
        )}
        <h3>New late rate</h3>
        <form action={saveLateRate} className="inline row-form">
          <label className="mini">₱ per minute late<input name="amount" type="number" min="0.01" step="0.01" required placeholder="e.g. 2.00" style={{ width: "7em" }} /></label>
          <StorePicker key={`new-${lateRates.length}-${sp.msg ?? sp.error ?? ""}`} stores={pickerStores([])} selected={[]} allStores={false}
            label="Stores for the new late rate" allNote="(stores not in another late rate)"
            taken={takenFor(null)} allTaken={allEntry ? "(another late rate has it)" : undefined} />
          <button type="submit">Add late rate</button>
        </form>
      </section>
      <section className="card stack">
        <h2>Undertime Rate Deduction</h2>
        <p className="muted">
          Set how much is deducted for undertime (leaving before the shift ends), per minute or per hour, and the stores it applies to.
          Undertime has no grace period: every minute short counts. Per hour is counted by the minute, so a part of an hour is
          deducted for the minutes only (e.g. ₱60 per hour and 20 minutes short = ₱20). A store can be in only one undertime rate.
          &quot;All stores&quot; covers every store not ticked in another undertime rate, including stores added later.
          Stores with no undertime rate keep the usual formula: minutes short × (daily rate ÷ paid minutes of the shift), or hourly rate ÷ 60.
          A day&apos;s late and undertime never take more than that day&apos;s pay. After a change, recompute any draft payroll; finalized payrolls never change.
        </p>
        {utRates.length === 0 && <p className="muted">No undertime rates yet, so every store uses the usual formula. Add one below.</p>}
        {utRates.map((r) => (
          <div className="type-row row-form" key={r.id}>
            <form action={saveUtRate} className="type-row">
              <input type="hidden" name="id" value={r.id} />
              {utUnitSelect(r.unit)}
              <label className="mini">Amount (₱)<input name="amount" type="number" min="0.01" step="0.01" defaultValue={r.amount} required style={{ width: "7em" }} /></label>
              <StorePicker key={`${r.id}-${r.unit}-${r.amount}-${r.all_stores}-${r.store_ids.join(",")}`} stores={pickerStores(r.store_ids)} selected={r.store_ids} allStores={r.all_stores}
                label={`Stores for undertime rate ${peso(Number(r.amount))} ${UT_UNIT_LABEL[r.unit]}`} allNote="(stores not in another undertime rate)"
                taken={utTakenFor(r.id)} allTaken={utAll && utAll.id !== r.id ? "(another undertime rate has it)" : undefined} />
              <button type="submit" className="secondary">Save</button>
            </form>
            <span className="muted">
              {peso(Number(r.amount))} {UT_UNIT_LABEL[r.unit]} · {r.all_stores
                ? `All other stores (${plural(utCoveredByAll, "store")} now)`
                : r.store_ids.map((sid) => storeName.get(sid) ?? "?").join(", ")}
            </span>
            <form action={deleteUtRate}>
              <input type="hidden" name="id" value={r.id} />
              <button type="submit" className="danger">Delete</button>
            </form>
          </div>
        ))}
        {utRates.length > 0 && noUtRate.length > 0 && (
          <p className="muted small-note">No undertime rate (usual formula): {noUtRate.map((st) => st.name).join(", ")}.</p>
        )}
        <h3>New undertime rate</h3>
        <form action={saveUtRate} className="inline row-form">
          {utUnitSelect()}
          <label className="mini">Amount (₱)<input name="amount" type="number" min="0.01" step="0.01" required placeholder="e.g. 2.00" style={{ width: "7em" }} /></label>
          <StorePicker key={`new-ut-${utRates.length}-${sp.msg ?? sp.error ?? ""}`} stores={pickerStores([])} selected={[]} allStores={false}
            label="Stores for the new undertime rate" allNote="(stores not in another undertime rate)"
            taken={utTakenFor(null)} allTaken={utAll ? "(another undertime rate has it)" : undefined} />
          <button type="submit">Add undertime rate</button>
        </form>
      </section>
    </>
  );
}
