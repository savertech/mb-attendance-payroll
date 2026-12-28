import "./globals.css";
import Link from "next/link";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { currentAccount } from "@/lib/accounts";
import { MENUS, menuHref, menusFor } from "@/lib/menu-access";
import { INSTALL_SCRIPT } from "./install-prompt";
import { LiveClock } from "./live-clock";
import { MainNav } from "./main-nav";
import { ServiceWorker } from "./service-worker";
import { THEME_SCRIPT, ThemeToggle } from "./theme-toggle";

export const metadata: Metadata = {
  title: "MB Attendance",
  description: "Multi-store attendance and payroll",
  applicationName: "MB Attendance",
  // Home-screen app on phones: manifest.ts for Android, these for iPhone/iPad (Safari → Share → Add to Home Screen).
  appleWebApp: { capable: true, title: "MB Attendance", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#171b21" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentAccount().catch(() => null);
  const allowed = user ? await menusFor(user).catch(() => null) : null;
  const menuItems = MENUS.filter((m) => !allowed || allowed[m.key])
    .map(({ key, href, label, also }) => ({ href: allowed ? menuHref(allowed, key) : href, label, also: [...also, href] }));
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} />
      </head>
      <body>
        <header className="top">
          <Link href="/" className="brand"><span className="brand-mark" aria-hidden="true">MB</span><span className="brand-name">MB Attendance</span></Link>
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
        <ServiceWorker />
      </body>
    </html>
  );
}
