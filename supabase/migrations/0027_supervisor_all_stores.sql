-- Scheduling supervisors can be given "All stores" (Settings → Accounts).
-- all_stores = true covers every store, including stores added later; account_stores is then ignored.
-- The app also adds this column by itself.
alter table accounts add column if not exists all_stores boolean not null default false;
