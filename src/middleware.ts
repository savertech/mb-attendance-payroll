import { NextResponse, type NextRequest } from "next/server";
import { getAccount } from "@/lib/accounts";
import { accessForPath, deniedRedirect, menusFor } from "@/lib/menu-access";
import { SESSION_COOKIE } from "@/lib/session";

// Everything except the login page, the store time clock (/kiosk, has its own device cookie) and the device
// intakes (/api/punches, /iclock for ZKTeco ADMS) and the phone-app files (manifest, service worker, icons,
// offline page) requires a signed-in, active account.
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
    // Menu Access (Settings → Accounts): a denied top menu is blocked here too, not just hidden.
    // Supervisors only get Schedule unless a menu is ticked Allow for them.
    // Payroll is checked per sub-tab.
    const key = accessForPath(path);
    if (key) {
      const allowed = await menusFor(account).catch(() => null);
      if (allowed && !allowed[key]) {
        const url = req.nextUrl.clone();
        url.pathname = deniedRedirect(allowed, key);
        url.search = "";
        return NextResponse.redirect(url);
      }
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
  matcher: ["/((?!login|kiosk|iclock|api/punches|_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|icons/).*)"],
};
