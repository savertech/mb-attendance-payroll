import type { ReactNode } from "react";
import { currentAccount } from "@/lib/accounts";
import { menusFor, PAYROLL_SUBS } from "@/lib/menu-access";
import { SubTabs } from "../sub-tabs";
import { PAYROLL_TABS } from "./tabs";

export default async function PayrollLayout({ children }: { children: ReactNode }) {
  // Sub-tabs denied in Settings → Accounts → Menu Access are hidden (and blocked in the middleware).
  const me = await currentAccount().catch(() => null);
  const allowed = me ? await menusFor(me).catch(() => null) : null;
  const tabs = PAYROLL_TABS.filter((t) => {
    const sub = PAYROLL_SUBS.find((p) => p.href === t.href);
    return !allowed || !sub || allowed[sub.key];
  });
  return (
    <>
      <div className="head no-print"><h1>Payroll</h1></div>
      <SubTabs tabs={tabs} label="Payroll" />
      {children}
    </>
  );
}
