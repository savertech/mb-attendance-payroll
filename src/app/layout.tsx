import "./globals.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { currentAccount } from "@/lib/accounts";

export const metadata = { title: "MB Attendance", description: "Multi-store attendance and payroll" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentAccount().catch(() => null);
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">MB Attendance</Link>
          {user && (<>
          {user.role === "supervisor" ? (
          <nav>
            <Link href="/schedule">Schedule</Link>
          </nav>
          ) : (
          <nav>
            <Link href="/">Dashboard</Link>
            <Link href="/employees">Employees</Link>
            <Link href="/schedule">Schedule</Link>
            <Link href="/payroll">Payroll</Link>
            <Link href="/overtime">Overtime</Link>
            <Link href="/reports">Reports</Link>
            <Link href="/cash-advances">Cash advances</Link>
            <Link href="/import">Import</Link>
            <Link href="/devices">Devices</Link>
            <Link href="/settings">Stores &amp; shifts</Link>
            {user.role === "admin" && <Link href="/accounts">Accounts</Link>}
          </nav>
          )}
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
