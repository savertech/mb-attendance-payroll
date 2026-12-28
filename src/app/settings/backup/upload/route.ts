import { revalidatePath } from "next/cache";
import { currentAccount } from "@/lib/accounts";
import { safeRestore } from "../restore";

export const dynamic = "force-dynamic";

const back = (req: Request, msg: string, err = false) =>
  Response.redirect(new URL(`/settings/backup?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`, req.url), 303);

/** Restore from an uploaded backup file (a route, not a server action, so large files are fine). */
export async function POST(req: Request) {
  const me = await currentAccount();
  if (!me || me.role !== "admin") return back(req, "Not restored: only admins can restore backups.", true);
  const fd = await req.formData();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return back(req, "Not restored: choose a backup file first.", true);
  if (fd.get("understand") !== "on") return back(req, "Not restored: tick the box to confirm you understand all current data will be replaced.", true);
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "RESTORE") return back(req, "Not restored: type RESTORE to confirm.", true);
  try {
    const msg = await safeRestore(Buffer.from(await file.arrayBuffer()));
    revalidatePath("/", "layout");
    return back(req, msg);
  } catch (e) {
    return back(req, `Not restored: ${e instanceof Error ? e.message.replace(/\.?$/, ".") : "the backup could not be loaded."} Your data was not changed.`, true);
  }
}
