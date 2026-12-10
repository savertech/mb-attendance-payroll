import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { currentAccount } from "@/lib/accounts";

export const dynamic = "force-dynamic";

const PAGE = "/settings/deduction-types";
const UUID = /^[0-9a-f-]{36}$/i;
const back = (msg: string, err = false) => redirect(`${PAGE}?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
const nameOf = (fd: FormData) => String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);

async function canEdit() {
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/login");
}

async function saveType(fd: FormData) {
  "use server";
  await canEdit();
  const id = String(fd.get("id") ?? "");
  const name = nameOf(fd);
  if (!name) back("Enter a name for the deduction type.", true);
  const [dup] = await sql<{ id: string }[]>`select id from deduction_types where lower(name) = lower(${name}) and id::text <> ${id}`;
  if (dup) back(`There is already a deduction type called ${name}.`, true);
  if (UUID.test(id)) {
    await sql`update deduction_types set name = ${name} where id = ${id}`;
  } else {
    await sql`insert into deduction_types (name) values (${name})`;
  }
  revalidatePath(PAGE);
  revalidatePath("/payroll/deductions");
  back(UUID.test(id) ? `Renamed to ${name}.` : `Added ${name}.`);
}

async function deleteType(fd: FormData) {
  "use server";
  await canEdit();
  const id = String(fd.get("id") ?? "");
  if (!UUID.test(id)) back("Deduction type not found.", true);
  const [t] = await sql<{ name: string; used: number }[]>`
    select t.name, (select count(*)::int from employee_deductions d where d.deduction_type_id = t.id) as used
    from deduction_types t where t.id = ${id}`;
  if (!t) back("Deduction type not found.", true);
  if (t.used > 0) back(`${t.name} is used by ${t.used} deduction${t.used === 1 ? "" : "s"}, so it can't be deleted. You can rename it instead.`, true);
  await sql`delete from deduction_types where id = ${id}`;
  revalidatePath(PAGE);
  revalidatePath("/payroll/deductions");
  back(`Deleted ${t.name}.`);
}

export default async function DeductionTypes({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role === "supervisor") redirect("/");
  const types = await sql<{ id: string; name: string; used: number }[]>`
    select t.id, t.name, (select count(*)::int from employee_deductions d where d.deduction_type_id = t.id) as used
    from deduction_types t order by t.name`;

  return (
    <>
      {sp.msg && <p className="notice success">{sp.msg}</p>}
      {sp.error && <p className="notice error">{sp.error}</p>}
      <section className="card stack">
        <h2>Deduction types</h2>
        <p className="muted">
          These are the choices in the Deduction type box on <Link className="link" href="/payroll/deductions">Payroll → Deductions</Link>.
          Renaming a type also renames it on deductions that use it; payslips already finalized keep the old name.
          A type in use can&apos;t be deleted.
        </p>
        {types.length === 0 && <p className="muted">No deduction types yet. Add one below.</p>}
        {types.map((t) => (
          <div className="type-row row-form" key={t.id}>
            <form action={saveType} className="type-row">
              <input type="hidden" name="id" value={t.id} />
              <input name="name" defaultValue={t.name} required maxLength={60} aria-label="Deduction type name" />
              <button type="submit" className="secondary">Save</button>
            </form>
            <span className="muted">{t.used ? `Used by ${t.used}` : "Not used"}</span>
            {t.used === 0 && (
              <form action={deleteType}>
                <input type="hidden" name="id" value={t.id} />
                <button type="submit" className="danger">Delete</button>
              </form>
            )}
          </div>
        ))}
        <h3>New deduction type</h3>
        <form action={saveType} className="inline row-form">
          <input name="name" required maxLength={60} placeholder="e.g. Cash shortage" aria-label="New deduction type" />
          <button type="submit">Add type</button>
        </form>
      </section>
    </>
  );
}
