import "./globals.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { currentAccount } from "@/lib/accounts";
import { MENUS, menuHref, menusFor } from "@/lib/menu-access";
import { LiveClock } from "./live-clock";
import { MainNav } from "./main-nav";
import { THEME_SCRIPT, ThemeToggle } from "./theme-toggle";

export const metadata = { title: "MB Attendance", description: "Multi-store attendance and payroll" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentAccount().catch(() => null);
  const allowed = user ? await menusFor(user).catch(() => null) : null;
  const menuItems = MENUS.filter((m) => !allowed || allowed[m.key])
    .map(({ key, href, label, also }) => ({ href: allowed ? menuHref(allowed, key) : href, label, also: [...also, href] }));
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <header className="top">
          <Link href="/" className="brand"><span className="brand-mark" aria-hidden="true">MB</span>MB Attendance</Link>
          {user && <MainNav items={menuItems} />}
          <LiveClock />
          <div className="theme-slot no-print"><ThemeToggle /></div>
          {user && (<>
          <div className="logout">
            <Link href="/account" className="muted">{user.displayName}</Link>
            <form action="/logout" method="post"><button type="submit" className="secondary">Sign out</button></form>
          </div>
          </>)}
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
