import postgres from "postgres";

const g = globalThis as unknown as { __sql?: ReturnType<typeof postgres> };

// Use Supabase's *Session pooler* (port 5432) or a direct connection.
// The Transaction pooler (port 6543) can leave connections stuck when queries are pipelined.
export const sql =
  g.__sql ??
  postgres(process.env.DATABASE_URL ?? "", {
    max: 10,
    // One query per connection at a time: extra queries wait for a free connection instead of pipelining.
    // Supported by postgres.js but missing from its type definitions.
    ...({ max_pipeline: 1 } as object),
    prepare: false, // safe with any Supabase pooler
    idle_timeout: 30, // seconds; give idle connections back to the pooler
    connect_timeout: 15, // seconds; fail fast instead of hanging when the database can't be reached
    max_lifetime: 60 * 30, // seconds
  });

if (process.env.NODE_ENV !== "production") g.__sql = sql;
