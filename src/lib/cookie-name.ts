/**
 * Browsers keep cookies per host name and ignore the port, so two copies of the app on one
 * server (http://server:3000 and http://server:3001) would share cookies and sign each other out.
 * Setting COOKIE_SUFFIX (letters/numbers, e.g. "friend2") in a copy's .env.local gives that copy
 * its own cookie names: mb_session_friend2, mb_kiosk_friend2. Unset = the original names.
 */
export function cookieName(base: string, suffix = process.env.COOKIE_SUFFIX): string {
  const s = (suffix ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return s ? `${base}_${s}` : base;
}
