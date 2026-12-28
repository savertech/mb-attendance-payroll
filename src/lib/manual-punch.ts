// Kiosk (employee ID + PIN) and admin manual punches, used until biometric devices are installed.
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { sql } from "./db";
import { cookieName } from "./cookie-name";
import { ensurePunchDirection, type PunchDirection } from "./punch-direction";
import { ensurePunchCorrections } from "./punch-corrections";

export const KIOSK_COOKIE = cookieName("mb_kiosk");
const MAX_FAILS = 5;
const LOCK_MINUTES = 10;
const DUPLICATE_WINDOW_MS = 2 * 60_000;

export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pin, salt, 32).toString("hex")}`;
}

export function checkPin(pin: string, stored: string | null): boolean {
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  const got = scryptSync(pin, salt, 32);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

export const isValidPin = (pin: string) => /^\d{4,6}$/.test(pin);

/** Create a kiosk "device" for a store and return the cookie value that authorizes this browser. */
export async function createKiosk(storeId: string): Promise<string> {
  const key = randomBytes(24).toString("hex");
  const [store] = await sql<{ code: string }[]>`select code from stores where id = ${storeId}`;
  const serial = `KIOSK-${store.code}-${randomBytes(3).toString("hex").toUpperCase()}`;
  await sql`
    insert into devices (store_id, serial_no, vendor, model, api_key_hash)
    values (${storeId}, ${serial}, 'kiosk', 'browser', ${createHash("sha256").update(key).digest("hex")})`;
  return `${serial}.${key}`;
}

export async function kioskFromCookie(value: string | undefined) {
  if (!value) return null;
  const i = value.lastIndexOf(".");
  if (i < 1) return null;
  const serial = value.slice(0, i), key = value.slice(i + 1);
  const [d] = await sql<{ id: string; store_id: string; store_name: string; api_key_hash: string }[]>`
    select d.id, d.store_id, s.name as store_name, d.api_key_hash
    from devices d join stores s on s.id = d.store_id
    where d.serial_no = ${serial} and d.vendor = 'kiosk'`;
  if (!d) return null;
  const a = Buffer.from(createHash("sha256").update(key).digest("hex"));
  const b = Buffer.from(d.api_key_hash);
  return a.length === b.length && timingSafeEqual(a, b) ? d : null;
}

export type KioskResult =
  | { ok: true; name: string; direction: "in" | "out"; at: Date; duplicate: boolean }
  | { ok: false; error: string };

/** Record a punch from a store kiosk after checking the employee's PIN. */
export async function kioskPunch(deviceId: string, employeeNo: string, pin: string): Promise<KioskResult> {
  const [e] = await sql<{ id: string; name: string; uid: string; pin_hash: string | null; pin_failed_count: number; pin_locked_until: Date | null }[]>`
    select id, first_name || ' ' || last_name as name, coalesce(device_user_id, employee_no) as uid,
           pin_hash, pin_failed_count, pin_locked_until
    from employees where upper(employee_no) = upper(${employeeNo.trim()}) and active`;
  const fail = { ok: false as const, error: "Wrong employee ID or PIN." };
  if (!e) return fail;
  if (e.pin_locked_until && e.pin_locked_until > new Date()) {
    return { ok: false, error: `Too many wrong PINs. Try again after ${LOCK_MINUTES} minutes or ask your manager.` };
  }
  if (!e.pin_hash) return { ok: false, error: "No PIN set yet. Ask your manager to set one." };
  if (!checkPin(pin, e.pin_hash)) {
    const fails = e.pin_failed_count + 1;
    await sql`update employees set pin_failed_count = ${fails >= MAX_FAILS ? 0 : fails},
      pin_locked_until = ${fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null} where id = ${e.id}`;
    return fail;
  }
  await sql`update employees set pin_failed_count = 0, pin_locked_until = null where id = ${e.id}`;

  const now = new Date();
  await ensurePunchCorrections();
  const [last] = await sql<{ punched_at: Date }[]>`
    select punched_at from punches where employee_id = ${e.id} and deleted_at is null order by punched_at desc limit 1`;
  const duplicate = !!last && now.getTime() - new Date(last.punched_at).getTime() < DUPLICATE_WINDOW_MS;
  if (!duplicate) {
    await sql`
      insert into punches (device_id, employee_id, device_user_id, punched_at, method, source)
      values (${deviceId}, ${e.id}, ${e.uid}, ${now}, 'pin', 'kiosk')
      on conflict (device_user_id, punched_at) do nothing`;
    await sql`update devices set last_seen_at = now() where id = ${deviceId}`;
  }
  // In or out: odd number of punches in the last 20 hours means they are now clocked in.
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from punches where employee_id = ${e.id} and deleted_at is null and punched_at > now() - interval '20 hours'`;
  return { ok: true, name: e.name, direction: n % 2 === 1 ? "in" : "out", at: duplicate ? new Date(last.punched_at) : now, duplicate };
}

/**
 * Admin-entered punch (forgot to clock, no device yet). A reason is required for the audit trail.
 * direction says whether it is the day's time in (first punch) or time out (last punch); payroll follows it.
 */
export async function adminPunch(employeeId: string, at: Date, reason: string, adminUser: string, direction: PunchDirection) {
  await ensurePunchDirection();
  const [e] = await sql<{ uid: string }[]>`select coalesce(device_user_id, employee_no) as uid from employees where id = ${employeeId}`;
  if (!e) throw new Error("Employee not found");
  // Same minute already recorded: just mark it as the chosen time in / time out.
  await sql`
    insert into punches (employee_id, device_user_id, punched_at, method, source, note, direction)
    values (${employeeId}, ${e.uid}, ${at}, 'manual', 'manual', ${`${reason} (by ${adminUser})`}, ${direction})
    on conflict (device_user_id, punched_at) do update set direction = excluded.direction`;
}
