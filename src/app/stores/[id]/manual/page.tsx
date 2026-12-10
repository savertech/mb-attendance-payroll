import Link from "next/link";
import { isSecureRequest } from "@/lib/cookie-secure";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { adminPunch, createKiosk, KIOSK_COOKIE } from "@/lib/manual-punch";
import { currentAccount } from "@/lib/accounts";
import { fmtTime } from "../../../format";
import { looksLikeProblem } from "@/lib/notice";

export const dynamic = "force-dynamic";

async function admin() {
  const u = await currentAccount();
  if (!u) redirect("/login");
  return u.username;
}

async function addPunch(formData: FormData) {
  "use server";
  const user = await admin();
  const storeId = String(formData.get("store_id"));
  const at = new Date(`${String(formData.get("at"))}:00+08:00`);
  const reason = String(formData.get("reason") ?? "").trim();
  if (isNaN(at.getTime()) || !reason) redirect(`/stores/${storeId}/manual?msg=Enter+a+time+and+a+reason`);
  if (at.getTime() > Date.now() + 5 * 60_000) redirect(`/stores/${storeId}/manual?msg=Time+cannot+be+in+the+future`);
  await adminPunch(String(formData.get("employee_id")), at, reason, user);
  revalidatePath(`/stores/${storeId}`);
  redirect(`/stores/${storeId}/manual?msg=Time+entry+saved`);
}

async function setupKiosk(formData: FormData) {
  "use server";
  await admin();
  const value = await createKiosk(String(formData.get("store_id")));
  (await cookies()).set(KIOSK_COOKIE, value, {
    httpOnly: true, sameSite: "lax", secure: await isSecureRequest(), maxAge: 400 * 24 * 3600, path: "/",
  });
  redirect("/kiosk");
}

export default async function Manual({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { id } = await params;
  const { msg } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [store] = await sql<{ id: string; name: string }[]>`select id, name from stores where id = ${id}`;
  if (!store) notFound();
  const emps = await sql<{ id: string; employee_no: string; name: string }[]>`
    select id, employee_no, first_name || ' ' || last_name as name
    from employees where store_id = ${id} and active order by last_name, first_name`;
  const recent = await sql<{ name: string; punched_at: Date; source: string; note: string | null }[]>`
    select e.first_name || ' ' || e.last_name as name, p.punched_at, p.source, p.note
    from punches p join employees e on e.id = p.employee_id
    where e.store_id = ${id} and p.source in ('kiosk','manual') and p.punched_at > now() - interval '3 days'
    order by p.punched_at desc limit 50`;
  const nowLocal = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16);

  return (
    <>
      <Link href={`/stores/${id}`} className="muted">← {store.name}</Link>
      <div className="head"><h1>Manual time entry and time clock</h1><span className="muted">{store.name}</span></div>
      {msg && <p className={`notice ${looksLikeProblem(msg) ? "error" : "success"}`}>{msg}</p>}

      <section className="card stack">
        <h2>Store time clock</h2>
        <p className="muted">Open this page on the store&apos;s phone or tablet and press the button. That device becomes the time clock: staff enter their employee ID and PIN to clock in and out. Then sign out of the admin account on it.</p>
        <form action={setupKiosk}><input type="hidden" name="store_id" value={id} /><button type="submit">Use this device as the store time clock</button></form>
      </section>

      <section className="card stack">
        <h2>Add a time entry</h2>
        <p className="muted">For a forgotten clock-in or clock-out. Each entry records who added it and why.</p>
        <form action={addPunch} className="toolbar">
          <input type="hidden" name="store_id" value={id} />
          <label>Employee
            <select name="employee_id" required>{emps.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.employee_no})</option>)}</select>
          </label>
          <label>Date and time<input type="datetime-local" name="at" defaultValue={nowLocal} required /></label>
          <label>Reason<input name="reason" placeholder="e.g. Forgot to clock out" required /></label>
          <button type="submit">Save entry</button>
        </form>
      </section>

      <p className="muted">Employee PINs and device IDs are now under <Link className="link" href={`/employees/pins?store=${id}`}>Employees → Pins and Device IDs</Link>.</p>

      <h2>Recent kiosk and manual entries</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Employee</th><th>Time</th><th>Source</th><th>Note</th></tr></thead>
          <tbody>
            {recent.length === 0 && <tr><td colSpan={4} className="muted">None in the last 3 days.</td></tr>}
            {recent.map((r, i) => (
              <tr key={i}>
                <td>{r.name}</td>
                <td>{new Date(r.punched_at).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })} {fmtTime(new Date(r.punched_at))}</td>
                <td>{r.source === "kiosk" ? "Time clock" : "Admin entry"}</td>
                <td>{r.note ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
