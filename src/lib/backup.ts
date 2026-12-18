// Database backups (Settings → Back-up): data only, no app code. A backup is a gzipped JSON file with every row of every
// app table, made by Postgres itself (to_jsonb), so it restores exactly on Supabase, the Windows server and the Ubuntu server.
import { promises as fs } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { sql } from "./db";

const SKIP = new Set(["schema_migrations", "backup_settings"]); // these belong to the install, not to the data
const FORMAT = "mb-attendance-backup";

export type BackupFile = { format: string; version: 1; created_at: string; tables: Record<string, unknown[]> };

/** App tables in the public schema, parents before children (foreign keys), so inserts never hit a missing parent. */
async function tablesInOrder(): Promise<string[]> {
  const tables = (await sql<{ t: string }[]>`
    select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' order by c.relname`).map((r) => r.t).filter((t) => !SKIP.has(t));
  const deps = await sql<{ child: string; parent: string }[]>`
    select c.relname as child, p.relname as parent from pg_constraint k
    join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
    join pg_namespace n on n.oid = c.relnamespace
    where k.contype = 'f' and n.nspname = 'public' and k.conrelid <> k.confrelid`;
  const out: string[] = [], done = new Set<string>(), visiting = new Set<string>();
  const visit = (t: string) => {
    if (done.has(t) || visiting.has(t)) return;
    visiting.add(t);
    deps.filter((d) => d.child === t && tables.includes(d.parent)).forEach((d) => visit(d.parent));
    visiting.delete(t); done.add(t); out.push(t);
  };
  tables.forEach(visit);
  return out;
}

/** Every row of every app table, as a gzipped JSON file. */
export async function makeBackup(): Promise<{ data: Buffer; name: string; rows: number }> {
  const tables: Record<string, unknown[]> = {};
  let rows = 0;
  for (const t of await tablesInOrder()) {
    const r = await sql.unsafe<{ j: unknown }[]>(`select to_jsonb(x) as j from public."${t.replace(/"/g, '""')}" x`);
    tables[t] = r.map((x) => x.j);
    rows += r.length;
  }
  const created = new Date();
  const file: BackupFile = { format: FORMAT, version: 1, created_at: created.toISOString(), tables };
  const stamp = new Date(created.getTime() + 8 * 3600_000).toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "");
  return { data: gzipSync(Buffer.from(JSON.stringify(file))), name: `mb-attendance-backup_${stamp}.json.gz`, rows };
}

/** Read a backup file (gzipped or plain JSON). Throws a readable error when it isn't one. */
export function readBackup(buf: Buffer): BackupFile {
  let text: string;
  try { text = (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8"); } catch { throw new Error("That file can't be opened. Pick a backup made on this page (.json.gz)."); }
  let f: BackupFile;
  try { f = JSON.parse(text); } catch { throw new Error("That file is not a backup made on this page."); }
  if (f?.format !== FORMAT || typeof f.tables !== "object" || !f.tables) throw new Error("That file is not a backup made on this page.");
  return f;
}

/**
 * Replace all data with the backup's, in one transaction (all or nothing). Tables the backup doesn't have are emptied;
 * columns added since the backup was made get their default values.
 */
export async function restoreBackup(f: BackupFile): Promise<{ rows: number; tables: number }> {
  const order = await tablesInOrder();
  const cols = await sql<{ t: string; c: string; identity: string | null }[]>`
    select table_name as t, column_name as c, case when is_identity = 'YES' then identity_generation end as identity
    from information_schema.columns where table_schema = 'public' and is_generated = 'NEVER'`;
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  let rows = 0, tables = 0;
  await sql.begin(async (tx) => {
    await tx.unsafe(`truncate ${order.map((t) => `public.${q(t)}`).join(", ")} restart identity cascade`);
    for (const t of order) {
      const data = (f.tables[t] ?? []) as Record<string, unknown>[];
      if (!data.length) continue;
      const have = new Set(cols.filter((c) => c.t === t).map((c) => c.c));
      const use = Object.keys(data[0]).filter((c) => have.has(c));
      if (!use.length) continue;
      const always = cols.some((c) => c.t === t && c.identity === "ALWAYS" && use.includes(c.c));
      const list = use.map(q).join(", ");
      for (let i = 0; i < data.length; i += 1000) {
        await tx.unsafe(
          `insert into public.${q(t)} (${list}) ${always ? "overriding system value " : ""}select ${list} from jsonb_populate_recordset(null::public.${q(t)}, $1::text::jsonb)`,
          [JSON.stringify(data.slice(i, i + 1000))] as never[]);
      }
      rows += data.length; tables++;
      // Identity/serial counters continue after the highest restored id.
      for (const c of cols.filter((c) => c.t === t && use.includes(c.c))) {
        const [s] = await tx<{ seq: string | null }[]>`select pg_get_serial_sequence(${`public.${q(t)}`}, ${c.c}) as seq`;
        if (s?.seq) await tx.unsafe(`select setval('${s.seq.replace(/'/g, "''")}', coalesce((select max(${q(c.c)}) from public.${q(t)}), 0) + 1, false)`);
      }
    }
  });
  return { rows, tables };
}

// ---------- Backups saved on the computer that runs the app ----------

const g = globalThis as unknown as { __backupReady?: Promise<void> | null };
function ensureSettings() {
  g.__backupReady ??= sql.unsafe(`create table if not exists backup_settings (
    id smallint primary key default 1 check (id = 1), folder text, updated_at timestamptz not null default now())`)
    .then(() => undefined, (e) => { g.__backupReady = null; throw e; });
  return g.__backupReady;
}

export const DEFAULT_FOLDER = path.join(process.cwd(), "backups");

export async function backupFolder(): Promise<string> {
  await ensureSettings();
  const [r] = await sql<{ folder: string | null }[]>`select folder from backup_settings where id = 1`;
  return r?.folder || DEFAULT_FOLDER;
}

export async function setBackupFolder(folder: string | null) {
  await ensureSettings();
  await sql`insert into backup_settings (id, folder, updated_at) values (1, ${folder}, now())
            on conflict (id) do update set folder = excluded.folder, updated_at = now()`;
}

const SAFE_NAME = /^[\w.-]+\.json(\.gz)?$/;
export const isBackupName = (n: string) => SAFE_NAME.test(n) && !n.includes("..");

export async function saveToFolder(data: Buffer, name: string): Promise<string> {
  const dir = await backupFolder();
  await fs.mkdir(dir, { recursive: true });
  const full = path.join(dir, name);
  await fs.writeFile(full, data);
  return full;
}

export async function listSaved(): Promise<{ name: string; size: number; at: Date }[]> {
  const dir = await backupFolder();
  try {
    const names = (await fs.readdir(dir)).filter(isBackupName);
    const out = await Promise.all(names.map(async (name) => { const s = await fs.stat(path.join(dir, name)); return { name, size: s.size, at: s.mtime }; }));
    return out.sort((a, b) => b.at.getTime() - a.at.getTime());
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return [];
    throw e;
  }
}

export async function readSaved(name: string): Promise<Buffer> {
  if (!isBackupName(name)) throw new Error("Unknown backup file.");
  return fs.readFile(path.join(await backupFolder(), name));
}

export async function deleteSaved(name: string) {
  if (!isBackupName(name)) throw new Error("Unknown backup file.");
  await fs.unlink(path.join(await backupFolder(), name));
}
