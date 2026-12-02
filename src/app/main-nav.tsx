"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface Item { href: string; label: string; also?: string[] }

const ALL: Item[] = [
  { href: "/", label: "Dashboard", also: ["/stores"] }, // store pages open from the dashboard cards
  { href: "/employees", label: "Employees" },
  { href: "/schedule", label: "Schedule" },
  { href: "/payroll", label: "Payroll" },
  { href: "/overtime", label: "Overtime" },
  { href: "/reports", label: "Reports" },
  { href: "/cash-advances", label: "Cash advances" },
  { href: "/import", label: "Import" },
  { href: "/devices", label: "Devices" },
  { href: "/settings", label: "Stores & shifts" },
  { href: "/accounts", label: "Accounts" },
];

const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

/** Top menu; the tab for the current page (or any page under it) is highlighted. */
export function MainNav({ role }: { role: string }) {
  const path = usePathname();
  const items = role === "supervisor" ? ALL.filter((i) => i.href === "/schedule")
    : ALL.filter((i) => i.href !== "/accounts" || role === "admin");
  const isActive = (i: Item) => (i.href === "/" ? path === "/" : under(path, i.href)) || (i.also ?? []).some((b) => under(path, b));
  return (
    <nav aria-label="Main">
      {items.map((i) => {
        const on = isActive(i);
        return <Link key={i.href} href={i.href} className={on ? "active" : undefined} aria-current={on ? "page" : undefined}>{i.label}</Link>;
      })}
    </nav>
  );
}
