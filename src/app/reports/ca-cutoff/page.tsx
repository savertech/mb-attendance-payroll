import { sql } from "@/lib/db";
import { manilaDate } from "@/lib/attendance";
import { currentCutoff, cutoffByStart, cutoffLabel, cutoffOptions, withPayrolls } from "@/lib/deductions";
import { loadCutoffRules, loadPayrollCutoffs } from "@/lib/cutoff-settings";
import { peso } from "../../format";
import { PrintButton } from "../../payroll/[id]/payslip/[employeeId]/print-button";

export const dynamic = "force-dynamic";

type Row = { id: string; name: string; employee_no: string; store: string; granted_on: string; amount: string; installment: string; balance: string; status: string; note: string | null };

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** New cash advances granted within one payroll cut-off. */
export default async function CaPerCutoff({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const today = manilaDate(new Date());
  const [rules, opened] = await Promise.all([loadCutoffRules(), loadPayrollCutoffs()]);
  const current = currentCutoff(today, rules, opened);
  const view = cutoffByStart(sp.cutoff ?? "", rules, opened) ?? current;
  const store = /^[0-9a-f-]{36}$/i.test(sp.store ?? "") ? sp.store! : "";

  const options = withPayrolls(cutoffOptions(today, 12, 0, rules), opened).filter((o) => o.start <= current.start);
  if (!options.some((o) => o.start === view.start)) options.push(view);
  options.sort((a, b) => b.start.localeCompare(a.start));

  const [stores, rows] = await Promise.all([
    sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`,
    sql<Row[]>`
      select c.id, e.first_name || ' ' || e.last_name as name, e.employee_no, s.name as store, c.granted_on::text,
             c.amount::text, c.installment::text, c.balance::text, c.status, c.note
      from cash_advances c join employees e on e.id = c.employee_id join stores s on s.id = e.store_id
      where c.granted_on between ${view.start}::date and ${view.end}::date
        ${store ? sql`and e.store_id = ${store}` : sql``}
      order by c.granted_on, s.name, e.last_name, e.first_name`,
  ]);
  const counted = rows.filter((r) => r.status !== "cancelled");
  const total = counted.reduce((t, r) => t + Number(r.amount), 0);
  const perCutoff = counted.reduce((t, r) => t + Number(r.installment), 0);
  const cancelled = rows.length - counted.length;
  const storeName = stores.find((s) => s.id === store)?.name ?? "All stores";

  return (
    <>
      <form className="toolbar no-print" key={`${view.start}|${store}`}>
        <label>Cut-off
          <select name="cutoff" defaultValue={view.start}>
            {options.map((o) => <option key={o.start} value={o.start}>{cutoffLabel(o)}{o.start === current.start ? " (current)" : ""}</option>)}
          </select>
        </label>
        <label>Store
          <select name="store" defaultValue={store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <button type="submit">Show report</button>
        <PrintButton />
      </form>
      <h2 className="report-title">New Cash Advances · {storeName} · {cutoffLabel(view)}</h2>
      <p className="muted">
        Cash advances granted from {shortDate(view.start)} to {shortDate(view.end)}.
        {cancelled > 0 && ` ${cancelled} cancelled ${cancelled === 1 ? "advance is" : "advances are"} listed but not counted in the totals.`}
      </p>
      <section className="kpis">
        <div className="kpi"><span>New cash advances</span><b>{counted.length}</b></div>
        <div className="kpi"><span>Total amount</span><b>{peso(total)}</b></div>
        <div className="kpi"><span>Total Payment This Cut-off</span><b>{peso(perCutoff)}</b></div>
      </section>
      <div className="table-wrap">
        <table className="report">
          <thead><tr><th>Date</th><th>Employee</th><th>Store</th><th className="num">Amount</th><th className="num">Per cut-off</th><th className="num">Balance now</th><th>Status</th><th>Note</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="muted">No cash advances were granted in this cut-off.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className={r.status === "cancelled" ? "inactive" : undefined}>
                <td>{shortDate(r.granted_on)}</td>
                <td>{r.name} <span className="muted">{r.employee_no}</span></td>
                <td>{r.store}</td>
                <td className="num">{peso(Number(r.amount))}</td>
                <td className="num">{peso(Number(r.installment))}</td>
                <td className="num">{peso(Number(r.balance))}</td>
                <td><span className={`chip p-${r.status}`}>{r.status}</span></td>
                <td className="muted">{r.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
          {counted.length > 0 && (
            <tfoot><tr><td colSpan={3}>Total ({counted.length})</td><td className="num">{peso(total)}</td><td className="num">{peso(perCutoff)}</td><td colSpan={3}></td></tr></tfoot>
          )}
        </table>
      </div>
    </>
  );
}
