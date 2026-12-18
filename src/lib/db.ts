import postgres from "postgres";

// One connection pool per server process. Next.js bundles pages, server actions, route handlers and
// middleware separately, so without caching on globalThis each bundle would open its own pool and
// together they exceed Supabase's Session pooler limit (15 clients on the free plan).
const g = globalThis as unknown as { __sql?: ReturnType<typeof postgres> };

// Use Supabase's *Session pooler* (port 5432) or a direct connection.
// The Transaction pooler (port 6543) can leave connections stuck when queries are pipelined.
export const sql = (g.__sql ??= postgres(process.env.DATABASE_URL ?? "", {
  max: Number(process.env.DB_POOL_MAX) || 5, // stays well under the pooler's 15, leaving room for a second process
  // One query per connection at a time: extra queries wait for a free connection instead of pipelining.
  // Supported by postgres.js but missing from its type definitions.
  ...({ max_pipeline: 1 } as object),
  prepare: false, // safe with any Supabase pooler
  idle_timeout: 20, // seconds; give idle connections back to the pooler
  connect_timeout: 15, // seconds; fail fast instead of hanging when the database can't be reached
  max_lifetime: 60 * 30, // seconds
}));
