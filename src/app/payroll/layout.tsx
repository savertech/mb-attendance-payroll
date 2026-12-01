import type { ReactNode } from "react";
import { SubTabs } from "../sub-tabs";
import { PAYROLL_TABS } from "./tabs";

export default function PayrollLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="head no-print"><h1>Payroll</h1></div>
      <SubTabs tabs={PAYROLL_TABS} label="Payroll" />
      {children}
    </>
  );
}
