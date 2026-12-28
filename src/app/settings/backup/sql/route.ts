import { currentAccount } from "@/lib/accounts";
import { pgDumpSql } from "@/lib/pg-dump";

export const dynamic = "force-dynamic";

/** Download a standard PostgreSQL backup (.sql) made with pg_dump. */
export async function GET(req: Request) {
  const me = await currentAccount();
  if (!me || me.role !== "admin") return new Response("Only admins can download backups.", { status: 403 });
  try {
    const data = await pgDumpSql();
    const stamp = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "");
    return new Response(new Uint8Array(data), {
      headers: { "content-type": "application/sql; charset=utf-8", "content-disposition": `attachment; filename="mb-attendance-postgres_${stamp}.sql"`, "cache-control": "no-store" },
    });
  } catch (e) {
    const msg = `Not downloaded: ${e instanceof Error ? e.message : "pg_dump failed."}`;
    return Response.redirect(new URL(`/settings/backup?error=${encodeURIComponent(msg)}`, req.url), 303);
  }
}
