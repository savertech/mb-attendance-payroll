import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { manilaDate } from "@/lib/attendance";
import { cutoffFor, cutoffLabel, stepCutoff } from "@/lib/deductions";
import { ensurePayGroups, kindLabel, loadPayGroups, rulesSummary, weekdayName } from "@/lib/pay-groups";
import { DEFAULT_RULES, rulesProblems, type CutoffRules, type Period } from "@/lib/periods";
import { FlashNotice } from "../../flash-notice";

export const dynamic = "force-dynamic";

const PAGE = "/settings/payroll-cutoff";
const UUID = /^[0-9a-f-]{36}$/i;

function rulesFrom(get: (k: string) => string | null | undefined): CutoffRules {
  const n = (k: string, d: number) => (get(k) == null || get(k) === "" ? d : Number(get(k)));
  if (get("kind") === "weekly") {
    return { ...DEFAULT_RULES, kind: "weekly", weekStartDay: n("week_start_day", 1), payWeekday: n("pay_weekday", 6), payWeeksLater: n("pay_weeks_later", 0) };
  }
  return {
    firstStartDay: n("first_start_day", 1), firstEndDay: n("first_end_day", 15),
    pay1Day: n("pay1_day", 15), pay1NextMonth: get("pay1_next_month") === "1",
    pay2Day: n("pay2_day", 30), pay2NextMonth: get("pay2_next_month") === "1",
  };
}

const go = (q: Record<string, string>) => redirect(`${PAGE}?${new URLSearchParams(q).toString()}`);

async function admin() {
  const me = await currentAccount();
  if (!me || me.role !== "admin") redirect("/login");
  await ensurePayGroups();
  return me;
}

async function saveGroup(fd: FormData) {
  "use server";
  const me = await admin();
  const id = String(fd.get("id") ?? "");
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  const r = rulesFrom((k) => fd.get(k) as string | null);
  const back = (msg: string, error = true) => go({ group: id || "new", [error ? "error" : "msg"]: msg });
  if (!name) back("Enter a name for the pay group.");
  const problems = rulesProblems(r);
  if (problems.length) back(problems.join(" "));
  const weekly = r.kind === "weekly";
  const row = {
    name, kind: weekly ? "weekly" : "semi_monthly",
    first_start_day: r.firstStartDay, first_end_day: r.firstEndDay, pay1_day: r.pay1Day, pay1_next_month: r.pay1NextMonth,
    pay2_day: r.pay2Day, pay2_next_month: r.pay2NextMonth,
    week_start_day: r.weekStartDay ?? 1, pay_weekday: r.payWeekday ?? 6, pay_weeks_later: r.payWeeksLater ?? 0,
    updated_by: me.id,
  };
  let savedId = id;
  try {
    if (UUID.test(id)) {
      await sql`update pay_groups set ${sql(row)}, updated_at = now() where id = ${id}`;
    } else {
      const [x] = await sql<{ id: string }[]>`insert into pay_groups ${sql(row)} returning id`;
      savedId = x.id;
    }
  } catch (e) {
    if ((e as { code?: string }).code === "23505") back(`There is already a pay group named ${name}.`);
    throw e;
  }
  if (fd.get("make_default") === "1") {
    await sql.begin(async (tx) => {
      await tx`update pay_groups set is_default = false where is_default and id <> ${savedId}`;
      await tx`update pay_groups set is_default = true where id = ${savedId}`;
    });
  }
  revalidatePath("/payroll");
  go({ group: savedId, msg: `${name} saved. Its cut-off days apply to payroll periods you open from now on; payrolls already opened keep their dates.` });
}

async function deleteGroup(fd: FormData) {
  "use server";
  await admin();
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) go({});
  const [g] = await sql<{ name: string; is_default: boolean; used: number }[]>`
    select name, is_default,
           (select count(*)::int from stores where pay_group_id = ${id}) + (select count(*)::int from employees where pay_group_id = ${id})
           + (select count(*)::int from payroll_periods where pay_group_id = ${id}) as used
    from pay_groups where id = ${id}`;
  if (!g) go({});
  if (g.is_default) go({ group: id, error: "The default pay group can't be deleted. Make another group the default first." });
  if (g.used > 0) go({ group: id, error: `${g.name} is used by stores, employees or payrolls, so it can't be deleted. Move them to another group first.` });
  await sql`delete from pay_groups where id = ${id}`;
  go({ msg: `${g.name} deleted.` });
}

async function saveStores(fd: FormData) {
  "use server";
  await admin();
  const groups = new Set((await sql<{ id: string }[]>`select id from pay_groups`).map((g) => g.id));
  const stores = await sql<{ id: string }[]>`select id from stores`;
  await sql.begin(async (tx) => {
    for (const s of stores) {
      const v = fd.get(`store_${s.id}`);
      if (v == null) continue;
      const gid = typeof v === "string" && groups.has(v) ? v : null; // blank = default group
      await tx`update stores set pay_group_id = ${gid} where id = ${s.id}`;
    }
  });
  revalidatePath("/payroll");
  go({ msg: "Store pay groups saved. Employees follow their store's pay group unless their profile picks another." });
}

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
const PAY_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

function upcoming(rules: CutoffRules, count = 6): Period[] {
  let p = cutoffFor(manilaDate(new Date()), rules);
  const out: Period[] = [];
  for (let i = 0; i < count; i++) { out.push(p); p = stepCutoff(p, 1, rules); }
  return out;
}

export default async function PayGroupsSettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role !== "admin") redirect("/");
  const groups = await loadPayGroups();
  const adding = sp.group === "new";
  const editing = adding ? undefined : groups.find((g) => g.id === sp.group) ?? groups.find((g) => g.isDefault) ?? groups[0];
  const saved = editing?.rules ?? DEFAULT_RULES;
  const previewing = sp.preview === "1";
  const shown = previewing ? rulesFrom((k) => sp[k]) : saved;
  const problems = previewing ? rulesProblems(shown) : [];
  const rules = problems.length ? saved : shown;
  const name = previewing ? sp.name ?? "" : editing?.name ?? "";
  const weekly = shown.kind === "weekly";
  const second = `${ord(shown.firstEndDay + 1)} to ${shown.firstStartDay === 1 ? "end of the month" : `${ord(shown.firstStartDay - 1)}`}`;

  const [counts, stores] = await Promise.all([
    sql<{ id: string; stores: number; own: number; total: number }[]>`
      select g.id,
             (select count(*)::int from stores s where s.active and coalesce(s.pay_group_id, d.id) = g.id) as stores,
             (select count(*)::int from employees e where e.active and e.pay_group_id = g.id) as own,
             (select count(*)::int from employees e join stores st on st.id = e.store_id
               where e.active and coalesce(e.pay_group_id, st.pay_group_id, d.id) = g.id) as total
      from pay_groups g cross join (select id from pay_groups where is_default) d`,
    sql<{ id: string; name: string; pay_group_id: string | null }[]>`select id, name, pay_group_id::text from stores where active order by name`,
  ]);
  const count = new Map(counts.map((c) => [c.id, c]));
  const defaultGroup = groups.find((g) => g.isDefault);

  return (
    <>
      {sp.msg && <FlashNotice text={sp.msg} kind="success" />}
      {(sp.error || problems.length > 0) && <p className="notice error">{sp.error ?? problems.join(" ")}</p>}
      <section className="card stack">
        <h2>Pay groups</h2>
        <p className="muted">
          Each pay group has its own cut-off days and pay days, semi-monthly or weekly. Put a store in a group below, and an employee
          in another group than their store&apos;s on their profile (Employees → Pay group). Payroll is opened per pay group in{" "}
          <Link className="link" href="/payroll">Payroll → Payroll Cut-off</Link>. Reports and filters that are not tied to one group use the default group&apos;s cut-offs.
        </p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Type</th><th>Cut-offs and pay days</th><th className="num">Stores</th><th className="num">Employees</th><th></th></tr></thead>
            <tbody>
              {groups.map((g) => {
                const c = count.get(g.id);
                return (
                  <tr key={g.id} className={g.id === editing?.id ? "selected" : undefined}>
                    <td><b>{g.name}</b> {g.isDefault && <span className="chip">Default</span>}</td>
                    <td>{kindLabel(g.rules)}</td>
                    <td>{rulesSummary(g.rules)}</td>
                    <td className="num">{c?.stores ?? 0}</td>
                    <td className="num" title={c?.own ? `${c.own} set on their profile` : undefined}>{c?.total ?? 0}{c?.own ? ` (${c.own} own)` : ""}</td>
                    <td><Link className="link" href={`${PAGE}?group=${g.id}`}>Edit</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div><Link className="button-secondary" href={`${PAGE}?group=new`}>Add pay group</Link></div>
      </section>

      <section className="card stack">
        <h2>{adding ? "New pay group" : `Edit ${editing?.name ?? ""}`}</h2>
        <form action={saveGroup} className="cutoff-form pay-group-form" key={JSON.stringify(shown) + name + (sp.group ?? "")}>
          <input type="hidden" name="id" value={adding ? "" : editing?.id ?? ""} />
          <input type="hidden" name="group" value={adding ? "new" : editing?.id ?? ""} />
          <fieldset>
            <legend>Pay group</legend>
            <label>Name
              <input name="name" defaultValue={name} required maxLength={60} placeholder="e.g. Group B, Weekly crew" />
            </label>
            <label>Type
              <select name="kind" defaultValue={weekly ? "weekly" : "semi_monthly"}>
                <option value="semi_monthly">Semi-monthly (2 cut-offs a month)</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
            {!editing?.isDefault && (
              <label className="check-label" title="Stores and employees not put in a group follow the default group."><input type="checkbox" name="make_default" value="1" /> Make this the default group (stores not put in a group follow it)</label>
            )}
          </fieldset>
          <fieldset className="semi-only">
            <legend>1st cut-off</legend>
            <label>From day
              <select name="first_start_day" defaultValue={shown.firstStartDay}>{DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>To day
              <select name="first_end_day" defaultValue={shown.firstEndDay}>{DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>Paid on
              <select name="pay1_day" defaultValue={shown.pay1Day}>{PAY_DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>of
              <select name="pay1_next_month" defaultValue={shown.pay1NextMonth ? "1" : "0"}>
                <option value="0">the month the cut-off ends</option>
                <option value="1">the following month</option>
              </select>
            </label>
          </fieldset>
          <fieldset className="semi-only">
            <legend>2nd cut-off</legend>
            <p className="muted small-note">Covers the remaining days{weekly ? "" : `: ${second}`}.</p>
            <label>Paid on
              <select name="pay2_day" defaultValue={shown.pay2Day}>{PAY_DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>of
              <select name="pay2_next_month" defaultValue={shown.pay2NextMonth ? "1" : "0"}>
                <option value="0">the month the cut-off ends</option>
                <option value="1">the following month</option>
              </select>
            </label>
          </fieldset>
          <p className="muted small-note semi-only">
            If the &quot;from&quot; day is after the &quot;to&quot; day (for example 26th to 10th), the 1st cut-off starts in the previous month.
            A pay day past the end of a short month falls on its last day.
          </p>
          <fieldset className="weekly-only">
            <legend>Weekly cut-off</legend>
            <label>Week starts on
              <select name="week_start_day" defaultValue={shown.weekStartDay ?? 1}>{WEEKDAYS.map((d) => <option key={d} value={d}>{weekdayName(d)}</option>)}</select>
            </label>
            <label>Paid on
              <select name="pay_weekday" defaultValue={shown.payWeekday ?? 6}>{WEEKDAYS.map((d) => <option key={d} value={d}>{weekdayName(d)}</option>)}</select>
            </label>
            <label>When
              <select name="pay_weeks_later" defaultValue={shown.payWeeksLater ?? 0}>
                <option value="0">right after the week ends (or on its last day)</option>
                <option value="1">one week later</option>
                <option value="2">two weeks later</option>
              </select>
            </label>
            <p className="muted small-note">
              Each cut-off is 7 days. Government contributions are worked out on a monthly basis and a weekly share is deducted each week; tax uses the BIR weekly table.
            </p>
          </fieldset>
          <div className="inline">
            <button type="submit" formAction={PAGE} formMethod="get" name="preview" value="1" className="secondary">Preview</button>
            <button type="submit">{adding ? "Add pay group" : "Save pay group"}</button>
          </div>
        </form>
        {editing && !editing.isDefault && (
          <form action={deleteGroup} className="inline">
            <input type="hidden" name="id" value={editing.id} />
            <button type="submit" className="danger">Delete {editing.name}</button>
            <span className="muted small-note">Only when no store, employee or payroll uses it.</span>
          </form>
        )}
      </section>

      <section className="card stack">
        <h2>{previewing && !problems.length ? "Preview (not saved yet)" : `Next cut-offs${editing ? ` · ${editing.name}` : ""}`}</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Cut-off</th><th>Covers</th><th className="num">Days</th><th>Pay date</th></tr></thead>
            <tbody>
              {upcoming(rules).map((p, i) => (
                <tr key={p.start}>
                  <td>{rules.kind === "weekly" ? `Week ${i + 1}` : p.cutoff === 1 ? "1st" : "2nd"}</td>
                  <td>{cutoffLabel(p)}</td>
                  <td className="num">{(new Date(p.end).getTime() - new Date(p.start).getTime()) / 86_400_000 + 1}</td>
                  <td>{fmt(p.payDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card stack">
        <h2>Stores</h2>
        <p className="muted">
          The pay group each store&apos;s employees are in. An employee can still be put in another group on their profile.
          Move a store between payroll cut-offs, not in the middle of one, so no day is paid twice or skipped.
        </p>
        <form action={saveStores} className="stack">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Store</th><th>Pay group</th></tr></thead>
              <tbody>
                {stores.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>
                      <select name={`store_${s.id}`} defaultValue={s.pay_group_id ?? ""} aria-label={`Pay group for ${s.name}`}>
                        <option value="">Default ({defaultGroup?.name ?? "Standard"})</option>
                        {groups.filter((g) => !g.isDefault).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div><button type="submit">Save store pay groups</button></div>
        </form>
      </section>
    </>
  );
}
