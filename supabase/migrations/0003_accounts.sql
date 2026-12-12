-- User accounts for the admin dashboard (replaces the single shared password).
-- The first sign-in with username "admin" and the ADMIN_PASSWORD from .env.local creates the first admin account.
drop table if exists app_users;

create table accounts (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  display_name text not null,
  password_hash text not null,
  role text not null default 'user' check (role in ('admin', 'user')),  -- admin can manage accounts
  active boolean not null default true,
  must_change_password boolean not null default false,
  session_version int not null default 1,   -- bumped on password change / deactivation to sign out old sessions
  failed_logins int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index accounts_username on accounts (lower(username));
alter table accounts enable row level security;
