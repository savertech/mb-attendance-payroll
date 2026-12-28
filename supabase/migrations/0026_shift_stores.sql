-- Which stores a shift is used at (Settings → Stores & Shifts → Shifts → Stores).
-- A shift with no rows here is used at ALL stores, so existing shifts keep working.
-- The Schedule page only offers a store the shifts that apply to it. The app also creates this table by itself.
create table if not exists shift_stores (
  shift_id uuid not null references shifts(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  primary key (shift_id, store_id)
);
create index if not exists shift_stores_store_idx on shift_stores (store_id);
