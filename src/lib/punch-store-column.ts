import { sql } from "./db";

// Same as supabase/migrations/0022_punch_store.sql: each punch keeps the store it was recorded at.
const SETUP = `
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
`;

const g = globalThis as unknown as { __punchStoreSetup?: Promise<unknown> };
/** Makes sure punches.store_id exists and is filled, so moving a device never changes where its old punches happened. */
export function ensurePunchStore(): Promise<unknown> {
  g.__punchStoreSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__punchStoreSetup = undefined;
    throw e;
  });
  return g.__punchStoreSetup;
}
