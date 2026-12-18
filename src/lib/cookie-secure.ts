import { headers } from "next/headers";

/**
 * Should cookies get the Secure flag for this request?
 * Browsers drop Secure cookies on plain http (except on localhost), so a phone opening
 * http://192.168.x.x:3000 would never stay signed in. Mark cookies Secure only when the
 * request actually came over HTTPS (directly or through a proxy/host such as Vercel).
 * COOKIE_SECURE=always|never overrides the detection.
 */
export async function isSecureRequest(): Promise<boolean> {
  const force = process.env.COOKIE_SECURE;
  if (force === "always") return true;
  if (force === "never" || process.env.INSECURE_COOKIES === "1") return false;
  const h = await headers();
  const proto = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  if (proto) return proto === "https";
  const origin = h.get("origin") ?? h.get("referer") ?? "";
  return origin.startsWith("https://");
}
