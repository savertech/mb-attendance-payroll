import "./globals.css";
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata = { title: "MB Attendance", description: "Multi-store attendance and payroll" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">MB Attendance</Link>
          <nav>
            <Link href="/">Stores</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
