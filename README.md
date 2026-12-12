# MB Attendance & Payroll

Multi-store attendance and payroll for Philippine stores. Stack: Next.js + Supabase (Postgres).

## Status: Phase 1 (core)
- `supabase/migrations/0001_init.sql`: stores, employees, shifts, devices, raw punches (device-agnostic, idempotent), daily attendance, OT requests, holidays, payroll periods/items, cash advances, other deductions, editable contribution tables.
- `src/lib/attendance.ts`: time in/out, late (15-min grace; past grace counts from shift start), undertime, OT (needs approval, min 30 min), night differential, overnight shifts. Asia/Manila time.
- `src/lib/payroll.ts`: semi-monthly payroll (cutoff 1 = 1st-15th paid 15th, cutoff 2 = 16th-end paid 30th), DOLE rest-day/holiday/OT/ND premiums, SSS/PhilHealth/Pag-IBIG/withholding tax, cash advances (never push net below zero), other deductions.
- `src/lib/ph-contributions.ts`: 2025 default rates. Verify yearly.

## Run tests
    npm install && npm test

## Status: Phase 2 (dashboard)
- `/` all stores: on duty now, clocked out, late today, not in yet, absent, plus a late/absent list. Each store box lists who is on duty with their shift (name and hours) and a late tag. Refreshes every minute.
- `/stores/[id]`: each employee's live status, shift, time in/out, late minutes.
- `POST /api/punches`: device-agnostic intake (see the comment in `src/app/api/punches/route.ts`). Idempotent, so devices can resend after going offline.
- Screenshots in `docs/`.

## Run locally
1. Create a Supabase project (free tier is enough for 15 stores / 80 staff), then run every file in `supabase/migrations` in order (0001, 0002, …) in its SQL editor. Optionally run `supabase/seed.sql` for demo data.
2. Copy `.env.example` to `.env.local` and set `DATABASE_URL`, `ADMIN_PASSWORD` and `SESSION_SECRET`. For Supabase use the **Session pooler** URI (port 5432), not the Transaction pooler (port 6543): with the transaction pooler, connections can get stuck and pages hang.
3. `npm install`, then `npm run build && npm start` (or `npm run dev` while developing), open http://localhost:3000. After `git pull`, rebuild before restarting.


## Status: Phase 3 (payroll)
- Admin login (single password from `ADMIN_PASSWORD`; everything except `/api/punches` requires it).
- `/payroll`: open a cutoff (1st-15th or 16th-end), compute it from punches, schedules, approved OT, holidays, cash advances and deductions, then finalize. Finalizing locks the period and reduces cash advance balances.
- Payslips per employee, printable or savable as PDF.
- Payroll > **Overtime** (`/payroll/overtime`): approve or reject time worked past shift end (only approved minutes are paid).
- Payroll > **Cash advances** (`/payroll/cash-advances`): add advances with a per-cutoff installment.

Not yet built: store and employee admin screens (add/edit via the Supabase table editor for now), per-store manager logins, holiday editor, exports for SSS/PhilHealth/Pag-IBIG reports.

## Manual log-in (until biometric devices arrive)
- **Store time clock** (`/kiosk`): on each store's phone or tablet, an admin signs in, opens the store page → *Manual time entry, PINs and time clock* → *Use this device as the store time clock*, then signs out. Staff clock in and out with their employee ID and a 4–6 digit PIN. Five wrong PINs lock that employee for 10 minutes; a second tap within 2 minutes is ignored.
- **Admin time entry**: add a forgotten clock-in/out with a required reason; the entry records who added it.
- **PINs** are set per employee on the same page (stored hashed).
- Kiosk and admin entries are tagged (`source = kiosk` / `manual`) so they can be told apart from biometric punches later.
- Run `supabase/migrations/0002_manual_punches.sql` after `0001`.

## ZKTeco attendance (USB or network)
- **USB / file import** (`/import`): upload the `attlog.dat` from a device's USB download, or CSV / Excel (.xlsx) exports from ZKTeco software. Several files at once; duplicates are skipped, so re-importing is safe. Unknown device user IDs are reported and linked automatically once you set that employee's device ID (store page → *Manual time entry, PINs and device IDs*).
- **Network, device pushes** (`/devices`): register the device serial, then set the device's *Cloud Server Setting* (ADMS) to this server. Punches arrive within seconds via `/iclock/cdata` (ZKTeco PUSH protocol). The server must be reachable from the store (deployed online, or a PC on the same network for testing).
- **Network, LAN pull** (`scripts/zk-pull.mjs`): for devices without Cloud Server. On a PC on the store network run `node scripts/zk-pull.mjs <device-ip>`; it saves an attlog file to upload on `/import`. Untested against real hardware yet.
- Some firmware (e.g. MB10-VL, push 3.0) always pushes over HTTPS and has no switch for it. `npm start` (`scripts/start.mjs`) therefore also opens an HTTPS entry on port 3443 (`ADMS_HTTPS_PORT`, self-signed certificate in `.adms-cert/`) that forwards to the app; set that port on such devices.
- Note: ADMS devices are identified by serial number only (how the protocol works), so only registered serials are accepted.

- Admins can **delete a device** on the Devices page (with a confirm step). The punches it recorded are kept, so attendance and payroll don't change; a deleted network device is refused until registered again, and a deleted store time clock must be set up again.
## User accounts
- Sign in with a username and password. Run `supabase/migrations/0003_accounts.sql`.
- **First sign-in**: username `admin` with the `ADMIN_PASSWORD` from `.env.local` creates the first admin account. After that `ADMIN_PASSWORD` is not used; the admin changes their password under *My account* (click your name, top right).
- **Settings > Accounts** (`/settings/accounts`, admins only): create accounts with a temporary password (the person must set their own at first sign-in), reset passwords, make someone admin, disable/enable accounts. You can't disable yourself or the last admin.
- Changing a password, resetting it or disabling an account signs that account out everywhere else. Five wrong passwords lock the account for 15 minutes.

## Employees, stores and shifts
- **Employees** page: search by name, employee no., device ID or position; filter by store and status. **Add employee** suggests the next employee number.
- Profile: personal details (birth date, mobile, email, address, emergency contact), employment (employee no., position, store, shift, rest days, date hired, biometric device ID, status / separation date), pay (daily or hourly rate, hours per day, minimum-wage-earner flag) and government IDs (SSS, PhilHealth, Pag-IBIG, TIN), plus notes.
- Setting a device ID links punches already received under that ID. Duplicate employee numbers or device IDs are refused.
- **Settings > Stores & shifts** (`/settings/stores-shifts`): add or edit stores (code, name, area, late grace, minimum OT, open/closed) and shifts (start, end, break; an end before the start is a night shift).
- **Delete employee** (admins only, bottom of the profile): type the employee no. to confirm. Refused if the person has payroll or cash advance records, which must be kept; set them to Separated / inactive instead. Deleting removes the profile, schedule and attendance summaries; raw clock-in records are kept but unlinked.
- Run `supabase/migrations/0004_employee_profiles.sql`.

## Staff scheduling
- **Schedule** page: a weekly roster per store (Monday–Sunday). Each cell is *Default* (the employee's usual shift / rest day), a specific shift, or *Day off*. Highlighted cells differ from the default. Holidays show in the header, the footer counts people per shift each day. **Copy last week**, previous/next week, and **Print / save as PDF**.
- The roster drives everything: the live dashboard (late / not in / day off) and payroll (lateness, undertime, rest-day pay) use the scheduled shift for that date.
- **Scheduling supervisor** role (Settings > Accounts): can only open the Schedule page, and only for the stores assigned to them. Admins and users can schedule every store.
- Run `supabase/migrations/0005_scheduling.sql`.

## Reports
- **Reports** tab with sub-tabs. To add one, create a page under `src/app/reports/<name>/` and list it in `src/app/reports/tabs.ts`.
- **Payroll** tab also has sub-tabs (`src/app/payroll/tabs.ts`): **Payroll Cut-off** (open, compute and finalize cutoffs, payslips) and **Deductions**.
- **Deductions**: extra deductions per employee (cash shortage, breakage, uniform…) with an amount, the cutoff it comes off (or every cutoff from then on) and remarks. They're subtracted when that cutoff's payroll is computed and listed with their remarks on the payslip. Deductions for a finalized cutoff are locked; an admin can **Reopen** that payroll (undoes its cash-advance installments), then finalize again. **Finalize** always recomputes first, and the cutoff page warns when deductions changed since the last compute. Run `supabase/migrations/0006_deduction_remarks.sql`.
- **Undertime Overtime Summary**: per employee for a date range (defaults to the current cutoff; max 62 days) and store. Shows days worked, late, undertime, overtime worked, and OT approved / pending / rejected, with an expandable day-by-day breakdown. Uses the roster shift for each day. **Download Excel (CSV)** and **Print**.
- No migration needed.
