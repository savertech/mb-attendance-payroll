import type { ReactNode } from "react";
import { currentAccount } from "@/lib/accounts";
import { SubTabs } from "../sub-tabs";
import { SETTINGS_TABS } from "./tabs";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const isAdmin = (await currentAccount())?.role === "admin";
  const tabs = SETTINGS_TABS.filter((t) => !t.adminOnly || isAdmin).map(({ href, label }) => ({ href, label }));
  return (
    <>
      <div className="head no-print"><h1>Settings</h1></div>
      <SubTabs tabs={tabs} label="Settings" />
      {children}
    </>
  );
}
