-- Role Access (Settings → Accounts): per-account Allow / Deny for single actions (e.g. Delete CA, Approve/Reject Overtime).
-- No row = the account's role decides. The app also creates this by itself (src/lib/permissions.ts, src/lib/cash-advance-approval.ts).
create table if not exists account_permissions (
  account_id uuid not null references accounts(id) on delete cascade,
  permission text not null,
  allowed boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references accounts(id) on delete set null,
  primary key (account_id, permission)
);
alter table account_permissions enable row level security;

-- Cash advances added by an account without "Approved/Reject CA" wait as 'pending' until approved ('active') or 'rejected'.
alter table cash_advances drop constraint if exists cash_advances_status_check;
alter table cash_advances add constraint cash_advances_status_check check (status in ('pending','active','paid','cancelled','rejected'));
alter table cash_advances add column if not exists decided_by uuid references accounts(id) on delete set null;
alter table cash_advances add column if not exists decided_at timestamptz;
