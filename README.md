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
- `/` all stores: on duty now, clocked out, late today, not in yet, absent, plus a late/absent list. Refreshes every minute.
- `/stores/[id]`: each employee's live status, shift, time in/out, late minutes.
- `POST /api/punches`: device-agnostic intake (see the comment in `src/app/api/punches/route.ts`). Idempotent, so devices can resend after going offline.
- Screenshots in `docs/`.

## Run locally
1. Create a Supabase project (free tier is enough for 15 stores / 80 staff), then run `supabase/migrations/0001_init.sql` in its SQL editor. Optionally run `supabase/seed.sql` for demo data.
2. Copy `.env.example` to `.env.local` and set `DATABASE_URL`, `ADMIN_PASSWORD` and `SESSION_SECRET`.
3. `npm install && npm run dev`, open http://localhost:3000.


## Status: Phase 3 (payroll)
- Admin login (single password from `ADMIN_PASSWORD`; everything except `/api/punches` requires it).
- `/payroll`: open a cutoff (1st-15th or 16th-end), compute it from punches, schedules, approved OT, holidays, cash advances and deductions, then finalize. Finalizing locks the period and reduces cash advance balances.
- Payslips per employee, printable or savable as PDF.
- `/overtime`: approve or reject time worked past shift end (only approved minutes are paid).
- `/cash-advances`: add advances with a per-cutoff installment.

Not yet built: store and employee admin screens (add/edit via the Supabase table editor for now), per-store manager logins, holiday editor, exports for SSS/PhilHealth/Pag-IBIG reports.
