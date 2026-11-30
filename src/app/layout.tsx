import "./globals.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

export const metadata = { title: "MB Attendance", description: "Multi-store attendance and payroll" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await verifySession((await cookies()).get(SESSION_COOKIE)?.value).catch(() => null);
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">MB Attendance</Link>
          {user && (<>
          <nav>
            <Link href="/">Stores</Link>
            <Link href="/payroll">Payroll</Link>
            <Link href="/overtime">Overtime</Link>
            <Link href="/cash-advances">Cash advances</Link>
            <Link href="/import">Import</Link>
            <Link href="/devices">Devices</Link>
          </nav>
          <form action="/logout" method="post" className="logout"><button type="submit" className="secondary">Sign out</button></form>
          </>)}
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
