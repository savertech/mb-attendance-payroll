-- Edit devices (Devices page): a device can be moved to another store.
-- Each punch now keeps the store it was recorded at, so moving a device does not rewrite where past punches happened.
-- The app also runs this by itself before a device's store is changed (src/lib/punch-store-column.ts).
alter table punches add column if not exists store_id uuid references stores(id) on delete set null;
update punches p set store_id = d.store_id from devices d where p.device_id = d.id and p.store_id is null;

create or replace function punches_set_store() returns trigger language plpgsql as $$
begin
  if new.store_id is null and new.device_id is not null then
    select store_id into new.store_id from devices where id = new.device_id;
  end if;
  return new;
end $$;
drop trigger if exists punches_set_store on punches;
create trigger punches_set_store before insert on punches for each row execute function punches_set_store();
