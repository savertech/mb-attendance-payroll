import type { ReactNode } from "react";
import { SubTabs } from "./sub-tabs";

export default function ReportsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="head no-print"><h1>Reports</h1></div>
      <SubTabs />
      {children}
    </>
  );
}
