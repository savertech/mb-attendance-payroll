"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

interface Item { href: string; label: string; also?: readonly string[] }

const under = (path: string, base: string) => path === base || path.startsWith(base + "/");

/** Top menu (only the menus this account may open, from Menu Access); the current page's tab is highlighted. */
export function MainNav({ items }: { items: Item[] }) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // On phones the menu scrolls sideways: bring the current tab into view, again when the phone is turned or the clock appears.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const show = () => {
      const on = el.querySelector<HTMLElement>("a.active");
      if (on && el.scrollWidth > el.clientWidth) el.scrollLeft += on.getBoundingClientRect().left - el.getBoundingClientRect().left - (el.clientWidth - on.offsetWidth) / 2;
    };
    show();
    const size = new ResizeObserver(show);
    size.observe(el);
    return () => size.disconnect();
  }, [path]);
  const isActive = (i: Item) => (i.href === "/" ? path === "/" : under(path, i.href)) || (i.also ?? []).some((b) => under(path, b));
  return (
    <nav aria-label="Main" ref={nav}>
      {items.map((i) => {
        const on = isActive(i);
        return <Link key={i.href} href={i.href} className={on ? "active" : undefined} aria-current={on ? "page" : undefined}>{i.label}</Link>;
      })}
    </nav>
  );
}
