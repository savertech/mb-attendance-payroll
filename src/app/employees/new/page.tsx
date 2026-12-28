import Link from "next/link";
import { sql } from "@/lib/db";
import { EmployeeForm } from "../employee-form";
import { formOptions } from "../options";
import { can } from "@/lib/permissions";
import { currentAccount } from "@/lib/accounts";

export const dynamic = "force-dynamic";

export default async function NewEmployee({ searchParams }: { searchParams: Promise<{ store?: string }> }) {
  const { store = "" } = await searchParams;
  const { stores, shifts, statuses, rates, otRates, payGroups } = await formOptions();
  const allowCustom = await can(await currentAccount(), "employees.customRate");
  // Suggest the next employee number (E0001, E0002, ...).
  const [{ next }] = await sql<{ next: number }[]>`
    select coalesce(max(substring(employee_no from '^E(\\d+)$')::int), 0) + 1 as next from employees`;
  return (
    <>
      <Link href="/employees" className="muted">← Employees</Link>
      <div className="head"><h1>Add employee</h1></div>
      {stores.length === 0 ? (
        <p className="notice">Add a store first on the <Link className="link" href="/settings/stores-shifts">Settings → Stores &amp; shifts</Link> page.</p>
      ) : !allowCustom && rates.length === 0 ? (
        <p className="notice">Add a rate first on <Link className="link" href="/settings/rates">Settings → Rates</Link>. Your account can&apos;t use custom rates.</p>
      ) : (
        <EmployeeForm
          allowCustom={allowCustom}
          stores={stores}
          shifts={shifts}
          statuses={statuses}
          rates={rates}
          otRates={otRates} payGroups={payGroups}
          initial={{ employee_no: `E${String(next).padStart(4, "0")}`, store_id: store, rate_type: "daily", pay_rate: rates[0]?.id ?? "custom-daily", rate: rates[0]?.amount ?? "", hours_per_day: "0", active: "1", rest_days: ["0"] }}
        />
      )}
    </>
  );
}
