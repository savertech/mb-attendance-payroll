import { currentAccount } from "@/lib/accounts";
import { makeBackup, readSaved } from "@/lib/backup";

export const dynamic = "force-dynamic";

/** ?new=1 makes a fresh backup and downloads it; ?saved=<name> downloads one saved on this computer. */
export async function GET(req: Request) {
  const me = await currentAccount();
  if (!me || me.role !== "admin") return new Response("Only admins can download backups.", { status: 403 });
  const u = new URL(req.url);
  let data: Buffer, name: string;
  if (u.searchParams.get("saved")) {
    name = u.searchParams.get("saved")!;
    try { data = await readSaved(name); } catch { return new Response("Backup not found.", { status: 404 }); }
  } else {
    ({ data, name } = await makeBackup());
  }
  return new Response(new Uint8Array(data), {
    headers: { "content-type": "application/gzip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
