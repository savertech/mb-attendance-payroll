import { cookies } from "next/headers";
import { KIOSK_COOKIE, kioskFromCookie } from "@/lib/manual-punch";
import { KioskForm } from "./kiosk-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Time clock" };

export default async function Kiosk() {
  const kiosk = await kioskFromCookie((await cookies()).get(KIOSK_COOKIE)?.value);
  if (!kiosk) {
    return (
      <div className="kiosk card">
        <h1>Time clock not set up</h1>
        <p className="muted">An admin needs to sign in on this phone or tablet, open the store page, and press “Use this device as the store time clock”.</p>
      </div>
    );
  }
  return <KioskForm storeName={kiosk.store_name} />;
}
