import Link from "next/link";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { periodFor } from "@/lib/periods";
import { peso } from "../format";

export const dynamic = "force-dynamic";

async function createPeriod(formData: FormData) {
  "use server";
  const [y, m] = String(formData.get("month")).split("-").map(Number);
  const cutoff = Number(formData.get("cutoff")) === 2 ? 2 : 1;
  if (!y || !m) redirect("/payroll");
  const p = periodFor(y, m, cutoff);
  const [row] = await sql<{ id: string }[]>`
    insert into payroll_periods (period_start, period_end, pay_date, cutoff)
    values (${p.start}, ${p.end}, ${p.payDate}, ${p.cutoff})
    on conflict (period_start, period_end) do update set pay_date = excluded.pay_date
    returning id`;
  redirect(`/payroll/${row.id}`);
}

export default async function PayrollList() {
  const periods = await sql<{ id: string; period_start: string; period_end: string; pay_date: string; status: string; employees: number; net: string | null }[]>`
    select p.id, p.period_start::text, p.period_end::text, p.pay_date::text, p.status,
           count(i.id)::int as employees, sum(i.net_pay)::text as net
    from payroll_periods p left join payroll_items i on i.period_id = p.id
    group by p.id order by p.period_start desc`;
  const now = new Date(Date.now() + 8 * 3600_000);
  const month = now.toISOString().slice(0, 7);
  const cutoff = now.getUTCDate() <= 15 ? 1 : 2;

  return (
    <>
      <div className="head"><h1>Payroll</h1></div>
      <form action={createPeriod} className="toolbar">
        <label>Month <input type="month" name="month" defaultValue={month} required /></label>
        <label>Cutoff
          <select name="cutoff" defaultValue={cutoff}>
            <option value="1">1st–15th (paid 15th)</option>
            <option value="2">16th–end (paid 30th)</option>
          </select>
        </label>
        <button type="submit">Open payroll period</button>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Period</th><th>Pay date</th><th>Status</th><th>Employees</th><th className="num">Total net pay</th></tr></thead>
          <tbody>
            {periods.length === 0 && <tr><td colSpan={5} className="muted">No payroll periods yet.</td></tr>}
            {periods.map((p) => (
              <tr key={p.id}>
                <td><Link className="link" href={`/payroll/${p.id}`}>{p.period_start} to {p.period_end}</Link></td>
                <td>{p.pay_date}</td>
                <td><span className={`chip p-${p.status}`}>{p.status}</span></td>
                <td>{p.employees}</td>
                <td className="num">{p.net ? peso(Number(p.net)) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
