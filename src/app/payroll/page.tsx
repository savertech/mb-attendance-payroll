import Link from "next/link";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { manilaDate } from "@/lib/attendance";
import { currentCutoff, cutoffLabel, cutoffOptions, fitAfterPayrolls, periodFromStart } from "@/lib/deductions";
import { loadPayrollCutoffs } from "@/lib/cutoff-settings";
import { loadPayGroup, loadPayGroups, rulesSummary } from "@/lib/pay-groups";
import { peso } from "../format";

export const dynamic = "force-dynamic";

async function createPeriod(formData: FormData) {
  "use server";
  const group = await loadPayGroup(String(formData.get("group") ?? ""));
  const back = `/payroll?group=${group.id}`;
  const chosen = periodFromStart(String(formData.get("start") ?? ""), group.rules);
  if (!chosen) redirect(back);
  const { period: p, clash } = fitAfterPayrolls(chosen, await loadPayrollCutoffs(group.id));
  if (clash) {
    const msg = `${cutoffLabel(chosen)} overlaps the payroll ${cutoffLabel(clash)} that is already open for ${group.name}. Pick another cut-off.`;
    redirect(`${back}&err=${encodeURIComponent(msg)}`);
  }
  const [row] = await sql<{ id: string }[]>`
    insert into payroll_periods (period_start, period_end, pay_date, cutoff, pay_group_id)
    values (${p.start}, ${p.end}, ${p.payDate}, ${p.cutoff}, ${group.id})
    on conflict (pay_group_id, period_start, period_end) do update set pay_date = case when payroll_periods.status = 'draft' then excluded.pay_date else payroll_periods.pay_date end
    returning id`;
  redirect(`/payroll/${row.id}`);
}

const fmtPay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });

export default async function PayrollList({ searchParams }: { searchParams: Promise<{ err?: string; group?: string }> }) {
  const { err, group: groupId } = await searchParams;
  const groups = await loadPayGroups();
  const group = groups.find((x) => x.id === groupId) ?? groups[0];
  const rules = group.rules;
  const today = manilaDate(new Date());
  const opened = await loadPayrollCutoffs(group.id);
  const options = cutoffOptions(today, 4, 2, rules)
    .map((o) => ({ rule: o, fit: fitAfterPayrolls(o, opened) }))
    .filter((o) => !o.fit.clash && (!opened.length || o.fit.period.end >= opened[opened.length - 1].end));
  const current = currentCutoff(today, rules, []);
  const periods = await sql<{ id: string; period_start: string; period_end: string; pay_date: string; status: string; employees: number; net: string | null }[]>`
    select p.id, p.period_start::text, p.period_end::text, p.pay_date::text, p.status,
           count(i.id)::int as employees, sum(i.net_pay)::text as net
    from payroll_periods p left join payroll_items i on i.period_id = p.id
    where p.pay_group_id = ${group.id}
    group by p.id order by p.period_start desc`;

  return (
    <>
      {err && <p className="notice error">{err}</p>}
      {groups.length > 1 && (
        <nav className="toolbar pay-group-pick" aria-label="Pay group">
          <span className="muted">Pay group</span>
          {groups.map((x) => (
            <Link key={x.id} href={`/payroll?group=${x.id}`} className={`chip${x.id === group.id ? " active" : ""}`} aria-current={x.id === group.id ? "true" : undefined}>
              {x.name}
            </Link>
          ))}
        </nav>
      )}
      {groups.length > 1 && <p className="muted small-note">{group.name}: {rulesSummary(rules)}. Only employees in this pay group are included.</p>}
      <form action={createPeriod} className="toolbar" key={group.id}>
        <input type="hidden" name="group" value={group.id} />
        <label>Cut-off
          <select name="start" defaultValue={current.start}>
            {options.map(({ rule, fit }) => (
              <option key={rule.start} value={rule.start}>
                {cutoffLabel(fit.period)} · paid {fmtPay(fit.period.payDate)}{rule.start === current.start ? " (current)" : ""}
                {opened.some((q) => q.start === fit.period.start && q.end === fit.period.end) ? " · already open" : ""}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Open payroll period</button>
        <Link className="link small-note" href="/settings/payroll-cutoff">Pay groups and cut-off days</Link>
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
