"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export interface SubTab { href: string; label: string }

/** Sub-tab bar. The active tab is the one whose href is the longest prefix of the current path. */
export function SubTabs({ tabs, label }: { tabs: SubTab[]; label: string }) {
  const path = usePathname();
  const hit = (href: string) => path === href || path.startsWith(href + "/");
  const active = tabs.filter((t) => hit(t.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="subtabs no-print" aria-label={label}>
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} className={t.href === active ? "active" : ""} aria-current={t.href === active ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
