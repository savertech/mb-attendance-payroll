# MB Attendance & Payroll

Multi-store attendance and payroll for Philippine stores. Stack: Next.js + Supabase (Postgres).

## Status: Phase 1 (core)
- `supabase/migrations/0001_init.sql`: stores, employees, shifts, devices, raw punches (device-agnostic, idempotent), daily attendance, OT requests, holidays, payroll periods/items, cash advances, other deductions, editable contribution tables.
- `src/lib/attendance.ts`: time in/out, late (15-min grace; past grace counts from shift start), undertime, OT (needs approval, min 30 min), night differential, overnight shifts. Asia/Manila time.
- `src/lib/payroll.ts`: semi-monthly payroll (cutoff 1 = 1st-15th paid 15th, cutoff 2 = 16th-end paid 30th), DOLE rest-day/holiday/OT/ND premiums, SSS/PhilHealth/Pag-IBIG/withholding tax, cash advances (never push net below zero), other deductions.
- `src/lib/ph-contributions.ts`: 2025 default rates. Verify yearly.

## Run tests
    npm install && npm test
