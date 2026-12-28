import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";
import { ensureEmploymentStatusColumn } from "@/lib/employment-status";

export const dynamic = "force-dynamic";

const PAGE = "/settings/employment-status";
const back = (msg: string, err = false) => redirect(`${PAGE}?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
const nameOf = (v: FormDataEntryValue | null) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 60);

async function canEdit() {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
}
const refresh = () => { revalidatePath(PAGE); revalidatePath("/employees"); revalidatePath("/payroll/deductions"); };

async function addStatus(fd: FormData) {
  "use server";
  await canEdit();
  await ensureEmploymentStatusColumn();
  const name = nameOf(fd.get("name"));
  if (!name) back("Enter a name for the employment status.", true);
  const [dup] = await sql<{ name: string }[]>`select name from employment_statuses where lower(name) = lower(${name})`;
  if (dup) back(`There is already a status called ${dup.name}.`, true);
  await sql`insert into employment_statuses (name) values (${name})`;
  refresh();
  back(`Added ${name}.`);
}

async function renameStatus(fd: FormData) {
  "use server";
  await canEdit();
  await ensureEmploymentStatusColumn();
  const old = String(fd.get("old") ?? "");
  const name = nameOf(fd.get("name"));
  if (!name) back("Enter a name for the employment status.", true);
  if (name === old) back("Nothing changed.");
  const [dup] = await sql<{ name: string }[]>`select name from employment_statuses where lower(name) = lower(${name}) and name <> ${old}`;
  if (dup) back(`There is already a status called ${dup.name}.`, true);
  await sql.begin(async (tx) => {
    await tx`update employment_statuses set name = ${name} where name = ${old}`;
    await tx`update employees set employment_status = ${name} where employment_status = ${old}`;
  });
  refresh();
  back(`Renamed ${old} to ${name}. Employees with that status were updated.`);
}

async function deleteStatus(fd: FormData) {
  "use server";
  await canEdit();
  await ensureEmploymentStatusColumn();
  const name = String(fd.get("old") ?? "");
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from employees where employment_status = ${name}`;
  if (n > 0) back(`${name} is used by ${n} employee${n === 1 ? "" : "s"}, so it can't be deleted. Change their status first, or rename it instead.`, true);
  await sql`delete from employment_statuses where name = ${name}`;
  refresh();
  back(`Deleted ${name}.`);
}

export default async function EmploymentStatusSettings({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/");
  await ensureEmploymentStatusColumn();
  const rows = await sql<{ name: string; used: number }[]>`
    select s.name, (select count(*)::int from employees e where e.employment_status = s.name and e.active) as used
    from employment_statuses s order by s.created_at, s.name`;

  return (
    <>
      {sp.msg && <p className="notice success">{sp.msg}</p>}
      {sp.error && <p className="notice error">{sp.error}</p>}
      <section className="card stack">
        <h2>Employment statuses</h2>
        <p className="muted">
          These are the choices for Employment status on each employee&apos;s profile and in the filters on{" "}
          <Link className="link" href="/employees">Employees</Link> and <Link className="link" href="/payroll/deductions">Payroll → Deductions</Link>.
          Renaming a status also updates the employees that have it. A status in use can&apos;t be deleted.
        </p>
        {rows.length === 0 && <p className="muted">No employment statuses yet. Add one below.</p>}
        {rows.map((r) => (
          <div className="type-row row-form" key={r.name}>
            <form action={renameStatus} className="type-row">
              <input type="hidden" name="old" value={r.name} />
              <input name="name" defaultValue={r.name} required maxLength={60} aria-label="Employment status name" />
              <button type="submit" className="secondary">Save</button>
            </form>
            <span className="muted">{r.used ? `${r.used} active employee${r.used === 1 ? "" : "s"}` : "Not used"}</span>
            {r.used === 0 && (
              <form action={deleteStatus}>
                <input type="hidden" name="old" value={r.name} />
                <button type="submit" className="danger">Delete</button>
              </form>
            )}
          </div>
        ))}
        <h3>New employment status</h3>
        <form action={addStatus} className="inline row-form">
          <input name="name" required maxLength={60} placeholder="e.g. Seasonal" aria-label="New employment status" />
          <button type="submit">Add status</button>
        </form>
      </section>
    </>
  );
}
