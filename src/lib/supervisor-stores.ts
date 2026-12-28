import { sql } from "./db";

// Same as supabase/migrations/0027_supervisor_all_stores.sql.
// Checks first so a normal start doesn't log an "already exists" notice.
const SETUP = `do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'accounts' and column_name = 'all_stores') then
    alter table accounts add column all_stores boolean not null default false;
  end if;
end $$;`;

const g = globalThis as unknown as { __supervisorAllStoresSetup?: Promise<unknown> };
/** Makes sure accounts.all_stores exists (a supervisor ticked "All stores", which covers stores added later). */
export function ensureSupervisorAllStores(): Promise<unknown> {
  g.__supervisorAllStoresSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__supervisorAllStoresSetup = undefined;
    throw e;
  });
  return g.__supervisorAllStoresSetup;
}

