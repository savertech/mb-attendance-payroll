"use server";
import { cookies } from "next/headers";
import { KIOSK_COOKIE, kioskFromCookie, kioskPunch, type KioskResult } from "@/lib/manual-punch";

export async function punchAction(_prev: KioskResult | null, formData: FormData): Promise<KioskResult> {
  const kiosk = await kioskFromCookie((await cookies()).get(KIOSK_COOKIE)?.value);
  if (!kiosk) return { ok: false, error: "This device is not set up as a time clock." };
  const employeeNo = String(formData.get("employee_no") ?? "");
  const pin = String(formData.get("pin") ?? "");
  if (!employeeNo || !pin) return { ok: false, error: "Enter your employee ID and PIN." };
  return kioskPunch(kiosk.id, employeeNo, pin);
}
