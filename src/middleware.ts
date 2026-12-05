import { NextResponse, type NextRequest } from "next/server";
import { getAccount } from "@/lib/accounts";
import { SESSION_COOKIE } from "@/lib/session";

// Everything except the login page, the store time clock (/kiosk, has its own device cookie) and the device
// intakes (/api/punches, /iclock for ZKTeco ADMS) requires a signed-in, active account.
export async function middleware(req: NextRequest) {
  const account = await getAccount(req.cookies.get(SESSION_COOKIE)?.value).catch(() => null);
  const path = req.nextUrl.pathname;
  if (account) {
    // A new or reset account must set its own password before doing anything else.
    if (account.mustChangePassword && path !== "/account" && path !== "/logout") {
      const url = req.nextUrl.clone();
      url.pathname = "/account";
      url.search = "";
      return NextResponse.redirect(url);
    }
    // Supervisors only build schedules.
    if (account.role === "supervisor" && !/^\/(schedule|account|logout)(\/|$)/.test(path)) {
      const url = req.nextUrl.clone();
      url.pathname = "/schedule";
      url.search = "";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(path)}`;
  const res = NextResponse.redirect(url);
  if (req.cookies.has(SESSION_COOKIE)) res.cookies.delete(SESSION_COOKIE);
  return res;
}

export const config = {
  runtime: "nodejs", // needs the database to check the account
  matcher: ["/((?!login|kiosk|iclock|api/punches|_next/static|_next/image|favicon.ico).*)"],
};
