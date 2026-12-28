import { makeBackup, readBackup, restoreBackup, saveToFolder } from "@/lib/backup";

/** Restore a backup after first saving the current data next to the other backups, so a mistake can be undone. */
export async function safeRestore(buf: Buffer): Promise<string> {
  const f = readBackup(buf);
  const before = await makeBackup();
  const safety = before.name.replace("mb-attendance-backup_", "before-restore_");
  await saveToFolder(before.data, safety);
  const r = await restoreBackup(f);
  const made = new Date(f.created_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
  return `Restored the backup from ${made} (${r.rows.toLocaleString()} records). The data from before the restore was saved as ${safety}. Sign in again if you were signed out.`;
}
