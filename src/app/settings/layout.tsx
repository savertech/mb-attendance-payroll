import type { ReactNode } from "react";
import { SubTabs } from "../sub-tabs";
import { SETTINGS_TABS } from "./tabs";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="head no-print"><h1>Settings</h1></div>
      <SubTabs tabs={SETTINGS_TABS} label="Settings" />
      {children}
    </>
  );
}
