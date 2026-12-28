import type { ReactNode } from "react";
import { SubTabs } from "../sub-tabs";
import { REPORT_TABS } from "./tabs";

export default function ReportsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="head no-print"><h1>Reports</h1></div>
      <SubTabs tabs={REPORT_TABS} label="Reports" />
      {children}
    </>
  );
}
