import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { peso } from "../../format";

export const dynamic = "force-dynamic";

async function add(formData: FormData) {
  "use server";
  const employeeId = String(formData.get("employee_id"));
  const amount = Number(formData.get("amount"));
  const installment = Number(formData.get("installment"));
  if (!(amount > 0) || !(installment > 0)) return;
  await sql`
    insert into cash_advances (employee_id, granted_on, amount, installment, balance, note)
    values (${employeeId}, (now() at time zone 'Asia/Manila')::date, ${amount}, ${Math.min(installment, amount)}, ${amount}, ${String(formData.get("note") ?? "") || null})`;
  revalidatePath("/payroll/cash-advances");
}

async function cancel(formData: FormData) {
  "use server";
  await sql`update cash_advances set status = 'cancelled' where id = ${String(formData.get("id"))} and status = 'active'`;
  revalidatePath("/payroll/cash-advances");
}

export default async function CashAdvances() {
  const emps = await sql<{ id: string; label: string }[]>`
    select e.id, e.last_name || ', ' || e.first_name || ' (' || s.name || ')' as label
    from employees e join stores s on s.id = e.store_id where e.active order by e.last_name, e.first_name`;
  const rows = await sql<{ id: string; name: string; store: string; granted_on: string; amount: string; installment: string; balance: string; status: string; note: string | null }[]>`
    select c.id, e.first_name || ' ' || e.last_name as name, s.name as store, c.granted_on::text, c.amount::text,
           c.installment::text, c.balance::text, c.status, c.note
    from cash_advances c join employees e on e.id = c.employee_id join stores s on s.id = e.store_id
    order by (c.status = 'active') desc, c.granted_on desc`;
  return (
    <>
      <p className="muted">Cash advances with an installment per cutoff. Installments are deducted each cutoff and applied when payroll is finalized.</p>
      <form action={add} className="toolbar">
        <label>Employee
          <select name="employee_id" required>{emps.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select>
        </label>
        <label>Amount <input type="number" name="amount" min="1" step="0.01" required className="small" /></label>
        <label>Per cutoff <input type="number" name="installment" min="1" step="0.01" required className="small" /></label>
        <label>Note <input name="note" /></label>
        <button type="submit">Add cash advance</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Employee</th><th>Store</th><th>Granted</th><th className="num">Amount</th><th className="num">Per cutoff</th><th className="num">Balance</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="muted">No cash advances.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}{r.note && <div className="muted">{r.note}</div>}</td><td>{r.store}</td><td>{r.granted_on}</td>
                <td className="num">{peso(Number(r.amount))}</td><td className="num">{peso(Number(r.installment))}</td>
                <td className="num"><b>{peso(Number(r.balance))}</b></td>
                <td><span className={`chip p-${r.status}`}>{r.status}</span></td>
                <td>{r.status === "active" && <form action={cancel}><input type="hidden" name="id" value={r.id} /><button className="secondary" type="submit">Cancel</button></form>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
