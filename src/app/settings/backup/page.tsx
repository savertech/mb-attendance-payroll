import path from "node:path";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentAccount } from "@/lib/accounts";
import { DEFAULT_FOLDER, backupFolder, deleteSaved, isBackupName, listSaved, makeBackup, readSaved, saveToFolder, setBackupFolder } from "@/lib/backup";
import { FlashNotice } from "../../flash-notice";
import { safeRestore } from "./restore";
import { findPgDump } from "@/lib/pg-dump";

export const dynamic = "force-dynamic";

const PAGE = "/settings/backup";
const back = (msg: string, err = false): never => redirect(`${PAGE}?${err ? "error" : "msg"}=${encodeURIComponent(msg)}`);
async function admin() {
  const me = await currentAccount();
  if (!me || me.role !== "admin") redirect("/login");
}
const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const fmtAt = (d: Date) => d.toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });

async function saveNow() {
  "use server";
  await admin();
  let where: string;
  try {
    const b = await makeBackup();
    where = await saveToFolder(b.data, b.name);
  } catch (e) {
    back(`Not saved: ${e instanceof Error ? e.message : "the backup failed."} Check the backup folder below.`, true);
  }
  revalidatePath(PAGE);
  back(`Backup saved to ${where!}.`);
}

async function saveFolder(fd: FormData) {
  "use server";
  await admin();
  const raw = String(fd.get("folder") ?? "").trim();
  if (fd.get("reset") === "1" || raw === "") { await setBackupFolder(null); back(`Backups will be saved in ${DEFAULT_FOLDER}.`); }
  if (!path.isAbsolute(raw)) back("Not saved: enter a full folder path, for example D:\\MB-Backups or /home/user/mb-backups.", true);
  try {
    const { promises: fs } = await import("node:fs");
    await fs.mkdir(raw, { recursive: true });
    await fs.access(raw, (await import("node:fs")).constants.W_OK);
  } catch {
    back(`Not saved: the app can't write to ${raw}. Pick another folder.`, true);
  }
  await setBackupFolder(raw);
  revalidatePath(PAGE);
  back(`Backups will be saved in ${raw}.`);
}

async function removeSaved(fd: FormData) {
  "use server";
  await admin();
  const name = String(fd.get("name") ?? "");
  try { await deleteSaved(name); } catch { back("Not deleted: backup not found.", true); }
  revalidatePath(PAGE);
  back(`Deleted ${name}.`);
}

async function restoreSaved(fd: FormData) {
  "use server";
  await admin();
  const name = String(fd.get("name") ?? "");
  if (!isBackupName(name)) back("Not restored: backup not found.", true);
  if (fd.get("understand") !== "on") back("Not restored: tick the box to confirm you understand all current data will be replaced.", true);
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "RESTORE") back("Not restored: type RESTORE to confirm.", true);
  let msg = "";
  try {
    msg = await safeRestore(await readSaved(name));
  } catch (e) {
    back(`Not restored: ${e instanceof Error ? e.message.replace(/\.?$/, ".") : "the backup could not be loaded."} Your data was not changed.`, true);
  }
  revalidatePath("/", "layout");
  back(msg);
}

const confirmFields = (
  <>
    <label className="check-label"><input type="checkbox" name="understand" /> I understand this replaces ALL current data with the backup</label>
    <label className="inline-label"><span>Type <b>RESTORE</b> to confirm</span><input name="confirm" autoComplete="off" className="small" /></label>
  </>
);

export default async function BackupSettings({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role !== "admin") redirect("/");
  const [folder, saved] = await Promise.all([backupFolder(), listSaved().catch(() => null)]);
  const pgDump = findPgDump();

  return (
    <>
      {sp.msg && <FlashNotice text={sp.msg} kind="success" seconds={15} />}
      {sp.error && <FlashNotice text={sp.error} kind="error" seconds={15} />}

      <section className="card stack">
        <h2>Back up</h2>
        <p className="muted">
          A backup holds all the data (employees, stores, schedules, time records, payroll, cash advances, deductions, settings and
          accounts) but not the app itself. If something happens to the data, restore the backup below. Keep copies somewhere
          safe, such as a USB drive or Google Drive.
        </p>
        <div className="backup-actions">
          <a className="button" href="/settings/backup/download?new=1">Download a backup to this device</a>
          <form action={saveNow}><button type="submit" className="secondary">Save a backup in the backup folder</button></form>
        </div>
        <h3>Standard PostgreSQL backup (.sql)</h3>
        <p className="muted">
          For pgAdmin or psql. It holds the app&apos;s tables with their data. To restore, open it in pgAdmin&apos;s Query Tool on the
          app&apos;s database and run it (or <code>psql -d mb_attendance -f file.sql</code>); it replaces the tables with the ones in the
          file. Needs PostgreSQL&apos;s <code>pg_dump</code> tool on the computer that runs the app{pgDump ? "" : " (not found here)"}.
        </p>
        <div className="backup-actions">
          <a className="button-secondary" href="/settings/backup/sql">Download PostgreSQL backup (.sql)</a>
        </div>
      </section>

      <section className="card stack">
        <h2>Backup folder</h2>
        <p className="muted">
          Where <b>Save a backup in the backup folder</b> puts the file, on the computer or server that runs the app. Use a full
          path, for example <code>D:\MB-Backups</code> on Windows or <code>/home/user/mb-backups</code> on Ubuntu. Empty uses the
          default: <code>{DEFAULT_FOLDER}</code>.
        </p>
        <form action={saveFolder} className="inline">
          <input name="folder" defaultValue={folder === DEFAULT_FOLDER ? "" : folder} placeholder={DEFAULT_FOLDER} className="wide-input" aria-label="Backup folder" />
          <button type="submit" className="secondary">Save folder</button>
        </form>
        <h3>Saved backups</h3>
        {saved === null && <p className="notice error">The app can&apos;t read {folder}. Pick another folder.</p>}
        {saved && saved.length === 0 && <p className="muted">No backups in {folder} yet.</p>}
        {saved && saved.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>File</th><th>Saved</th><th className="num">Size</th><th></th></tr></thead>
              <tbody>
                {saved.map((b) => (
                  <tr key={b.name}>
                    <td>{b.name}</td><td>{fmtAt(b.at)}</td><td className="num">{fmtSize(b.size)}</td>
                    <td>
                      <div className="backup-actions">
                        <a className="link" href={`/settings/backup/download?saved=${encodeURIComponent(b.name)}`}>Download</a>
                        <details className="restore-saved">
                          <summary className="link">Restore…</summary>
                          <form action={restoreSaved} className="stack-sm backup-confirm">
                            <input type="hidden" name="name" value={b.name} />
                            {confirmFields}
                            <div><button type="submit" className="danger">Restore this backup</button></div>
                          </form>
                        </details>
                        <form action={removeSaved}><input type="hidden" name="name" value={b.name} /><button type="submit" className="link-button">Delete</button></form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card stack backup-danger">
        <h2>Restore from a backup file</h2>
        <p>
          <b>This replaces ALL current data</b> with the data in the backup. Anything added after the backup was made is lost.
          To be safe, the app first saves the current data in the backup folder (named <code>before-restore_…</code>), so you can
          go back if you picked the wrong file.
        </p>
        <form action="/settings/backup/upload" method="post" encType="multipart/form-data" className="stack-sm backup-confirm">
          <label>Backup file<input type="file" name="file" accept=".gz,.json,application/gzip,application/json" required /></label>
          {confirmFields}
          <div><button type="submit" className="danger">Upload and restore</button></div>
        </form>
      </section>
    </>
  );
}
