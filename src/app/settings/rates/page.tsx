import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { ensureOvertimeRates, ensurePayRates, OT_UNIT_LABEL } from "@/lib/pay-rates";
import { FlashNotice } from "../../flash-notice";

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
    </>
  );
}
