"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface Item { href: string; label: string; also?: readonly string[] }

const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

/** Top menu (only the menus this account may open, from Menu Access); the current page's tab is highlighted. */
export function MainNav({ items }: { items: Item[] }) {
  const path = usePathname();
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
