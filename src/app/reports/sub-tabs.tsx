"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { REPORT_TABS } from "./tabs";

export function SubTabs() {
  const path = usePathname();
  return (
    <nav className="subtabs no-print" aria-label="Reports">
      {REPORT_TABS.map((t) => (
        <Link key={t.href} href={t.href} className={path.startsWith(t.href) ? "active" : ""} aria-current={path.startsWith(t.href) ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
