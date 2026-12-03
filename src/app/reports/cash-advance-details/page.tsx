import Link from "next/link";
import { sql } from "@/lib/db";
import { loadCashAdvanceDetails, summarize, type Advance, type Payment } from "@/lib/cash-advance-details";
import { peso } from "../../format";
import { TableSearch } from "../../table-search";
import { PrintButton } from "../../payroll/[id]/payslip/[employeeId]/print-button";

export const dynamic = "force-dynamic";

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Every employee who has had a cash advance: totals granted, paid, remaining balance. */
export default async function CashAdvanceDetails({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const store = /^[0-9a-f-]{36}$/i.test(sp.store ?? "") ? sp.store! : "";
  const show = sp.show === "all" ? "all" : "balance";
  const [stores, emps, data] = await Promise.all([
    sql<{ id: string; name: string }[]>`select id, name from stores where active order by name`,
    sql<{ id: string; name: string; employee_no: string; store: string; active: boolean }[]>`
      select e.id, e.last_name || ', ' || e.first_name as name, e.employee_no, s.name as store, e.active
      from employees e join stores s on s.id = e.store_id
      where exists (select 1 from cash_advances c where c.employee_id = e.id) ${store ? sql`and e.store_id = ${store}` : sql``}
      order by e.last_name, e.first_name`,
    loadCashAdvanceDetails({ store }),
  ]);
  const group = <T extends { employee_id: string }>(xs: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of xs) (m.get(x.employee_id) ?? m.set(x.employee_id, []).get(x.employee_id)!).push(x);
    return m;
  };
  const adv = group<Advance>(data.advances);
  const pend = group<Payment>(data.pending);
  const rows = emps
    .map((e) => ({ ...e, s: summarize(adv.get(e.id) ?? [], pend.get(e.id) ?? []) }))
    .filter((r) => show === "all" || r.s.balance > 0);
  const t = rows.reduce((a, r) => ({ granted: a.granted + r.s.granted, paid: a.paid + r.s.paid, balance: a.balance + r.s.balance, pending: a.pending + r.s.pending }),
    { granted: 0, paid: 0, balance: 0, pending: 0 });
  const storeName = stores.find((s) => s.id === store)?.name ?? "All stores";

  return (
    <>
      <form className="toolbar no-print" key={`${store}|${show}`}>
        <label>Store
          <select name="store" defaultValue={store}>
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Show
          <select name="show" defaultValue={show}>
            <option value="balance">With remaining balance</option>
            <option value="all">Everyone with a cash advance</option>
          </select>
        </label>
        <button type="submit">Show report</button>
        <PrintButton />
      </form>
      <h2 className="report-title">Cash Advance Details · {storeName}</h2>
      <p className="muted">
        Paid counts installments on finalized payrolls. Installments on a payroll that isn&apos;t finalized yet are shown as pending and
        are not taken off the balance until it is. Click a name to see that employee&apos;s full history.
      </p>
      <section className="kpis">
        <div className="kpi"><span>Employees</span><b>{rows.length}</b></div>
        <div className="kpi"><span>Total granted</span><b>{peso(t.granted)}</b></div>
        <div className="kpi"><span>Total paid</span><b>{peso(t.paid)}</b></div>
        <div className="kpi bad"><span>Remaining balance</span><b>{peso(t.balance)}</b></div>
        {t.pending > 0 && <div className="kpi warn"><span>Pending (draft payroll)</span><b>{peso(t.pending)}</b></div>}
      </section>
      {rows.length > 0 && <TableSearch tableId="ca-details" placeholder="Search employee name, ID or store" />}
      <div className="table-wrap">
        <table id="ca-details" className="report">
          <thead><tr>
            <th>Employee</th><th>Store</th><th className="num">Advances</th><th>Last advance</th>
            <th className="num">Granted</th><th className="num">Paid</th><th className="num">Pending</th><th className="num">Balance</th>
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="muted">{show === "all" ? "No cash advances yet." : "No one has a remaining cash advance balance."}</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} data-search={`${r.name} ${r.employee_no} ${r.store}`.toLowerCase()} className={r.active ? undefined : "inactive"}>
                <td>
                  <Link className="link" href={`/reports/cash-advance-details/${r.id}`}><b>{r.name}</b></Link> <span className="muted">{r.employee_no}</span>
                  {!r.active && <span className="chip"> Resigned</span>}
                </td>
                <td>{r.store}</td>
                <td className="num">{r.s.count}{r.s.active > 0 && <span className="muted"> ({r.s.active} open)</span>}</td>
                <td>{r.s.lastGranted ? fmt(r.s.lastGranted) : "—"}</td>
                <td className="num">{peso(r.s.granted)}</td>
                <td className="num">{peso(r.s.paid)}</td>
                <td className="num">{r.s.pending ? peso(r.s.pending) : "—"}</td>
                <td className="num"><b>{peso(r.s.balance)}</b></td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot><tr><td colSpan={4}>Total ({rows.length})</td><td className="num">{peso(t.granted)}</td><td className="num">{peso(t.paid)}</td>
              <td className="num">{t.pending ? peso(t.pending) : "—"}</td><td className="num">{peso(t.balance)}</td></tr></tfoot>
          )}
        </table>
      </div>
    </>
  );
}
