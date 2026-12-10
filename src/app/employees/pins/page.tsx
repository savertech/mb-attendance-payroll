import { sql } from "@/lib/db";
import { loadEmploymentStatuses } from "@/lib/employment-status";
import { FlashNotice } from "../../flash-notice";
import { SubTabs } from "../../sub-tabs";
import { EMPLOYEE_TABS } from "../tabs";
import { PinsTable, type PinRow } from "./pins-table";
import { setDeviceId, setPin } from "./actions";

export const dynamic = "force-dynamic";

export default async function Pins({ searchParams }: { searchParams: Promise<{ q?: string; store?: string; emp?: string; msg?: string; err?: string }> }) {
  const { q = "", store = "", emp = "", msg, err } = await searchParams;
  const statuses = await loadEmploymentStatuses();
  const stores = await sql<{ id: string; name: string }[]>`select id, name from stores order by name`;
  const rows = await sql<PinRow[]>`
    select e.id, e.employee_no, e.first_name || ' ' || e.last_name as name, e.store_id, s.name as store,
           e.employment_status, e.device_user_id, e.pin_hash is not null as has_pin
    from employees e join stores s on s.id = e.store_id
    where e.active
    order by e.last_name, e.first_name`;
  return (
    <>
      <div className="head"><h1>Employees</h1></div>
      <SubTabs tabs={EMPLOYEE_TABS} label="Employees" />
      {msg && <FlashNotice text={msg} kind={err ? "error" : "success"} seconds={err ? 15 : 10} />}
      <h2>Employee PINs and device IDs</h2>
      <p className="muted">The device ID is the user number the employee is enrolled under on the ZKTeco device. The PIN is what they type on the store time clock. Active employees only.</p>
      <PinsTable rows={[...rows]} stores={[...stores]} statuses={statuses} initial={{ q, store, emp }} setDeviceId={setDeviceId} setPin={setPin} />
    </>
  );
}
