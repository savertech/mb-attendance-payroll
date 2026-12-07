import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { ensurePayRates } from "@/lib/pay-rates";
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
  return { name, basis, amount };
}

async function saveRate(fd: FormData) {
  "use server";
  await canEdit();
  await ensurePayRates();
  const id = String(fd.get("id") ?? "");
  const r = readRate(fd);
  const [dup] = await sql<{ id: string }[]>`select id from pay_rates where lower(name) = lower(${r.name}) and id::text <> ${id}`;
  if (dup) back(`There is already a rate called ${r.name}.`, true);
  let msg: string;
  if (UUID.test(id)) {
    const [old] = await sql<{ basis: string; amount: string }[]>`select basis, amount::text from pay_rates where id = ${id}`;
    if (!old) back("Rate not found.", true);
    const updated = await sql.begin(async (tx) => {
      await tx`update pay_rates set name = ${r.name}, basis = ${r.basis}, amount = ${r.amount} where id = ${id}`;
      // Everyone on this rate follows it. Draft payrolls then show "Payroll needs to be recomputed"; finalized ones never change.
      const res = await tx`update employees set rate_type = ${r.basis}, rate = ${r.amount}, updated_at = now()
                           where pay_rate_id = ${id} and (rate_type <> ${r.basis} or rate <> ${r.amount})`;
      return res.count;
    });
    msg = `Saved ${r.name}.` + (updated ? ` Updated the pay of ${plural(updated, "employee")} on this rate. Recompute any draft payroll.` : "");
  } else {
    await sql`insert into pay_rates (name, basis, amount) values (${r.name}, ${r.basis}, ${r.amount})`;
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

export default async function Rates({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/");
  await ensurePayRates();
  const rates = await sql<{ id: string; name: string; basis: string; amount: string; used: number }[]>`
    select r.id, r.name, r.basis, r.amount::text, (select count(*)::int from employees e where e.pay_rate_id = r.id) as used
    from pay_rates r order by r.name`;
  const [{ custom }] = await sql<{ custom: number }[]>`select count(*)::int as custom from employees where pay_rate_id is null`;

  const basisSelect = (v = "daily") => (
    <select name="basis" defaultValue={v} aria-label="Pay basis">
      <option value="daily">Daily</option>
      <option value="hourly">Hourly</option>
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
          Picking one fills in the employee&apos;s rate. Changing a rate&apos;s amount or basis here changes the pay of every employee on it;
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
          <button type="submit">Add rate</button>
        </form>
      </section>
    </>
  );
}
