// Standard PostgreSQL backup (.sql) made with pg_dump, for pgAdmin / psql. Needs pg_dump on the computer running the app.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

/** pg_dump on PATH, PG_DUMP_PATH, or the usual Windows / Linux install folders (newest version first). */
export function findPgDump(): string | null {
  if (process.env.PG_DUMP_PATH && existsSync(process.env.PG_DUMP_PATH)) return process.env.PG_DUMP_PATH;
  const exe = process.platform === "win32" ? "pg_dump.exe" : "pg_dump";
  const roots = process.platform === "win32"
    ? [process.env.ProgramFiles ?? "C:\\Program Files", process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)"].map((p) => path.join(p, "PostgreSQL"))
    : ["/usr/lib/postgresql", "/usr/pgsql", "/opt/homebrew/opt", "/usr/local/opt"];
  const found: { v: number; p: string }[] = [];
  for (const root of roots) {
    try {
      for (const d of readdirSync(root)) {
        const p = path.join(root, d, "bin", exe);
        if (existsSync(p)) found.push({ v: parseFloat(d.replace(/\D+/g, "")) || 0, p });
      }
    } catch { /* not installed there */ }
  }
  if (found.length) return found.sort((a, b) => b.v - a.v)[0].p;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const p = path.join(dir, exe);
    if (dir && existsSync(p)) return p;
  }
  return null;
}

/**
 * The app's tables (public schema), structure and data, as plain SQL that drops and recreates them, so it can be run in
 * pgAdmin's Query Tool or with psql to bring the data back.
 */
export function pgDumpSql(): Promise<Buffer> {
  const bin = findPgDump();
  if (!bin) {
    return Promise.reject(new Error(
      "pg_dump was not found on the computer that runs the app. Install PostgreSQL (its tools include pg_dump), " +
      "or use the regular backup button above."));
  }
  return new Promise((resolve, reject) => {
    const p = spawn(bin, ["--dbname", process.env.DATABASE_URL ?? "", "--schema=public", "--no-owner", "--no-privileges",
      "--clean", "--if-exists", "--format=plain", "--encoding=UTF8"], { windowsHide: true });
    const out: Buffer[] = [], err: Buffer[] = [];
    p.stdout.on("data", (c) => out.push(c));
    p.stderr.on("data", (c) => err.push(c));
    p.on("error", (e) => reject(new Error(`pg_dump could not start: ${e.message}`)));
    p.on("close", (code) => {
      if (code === 0) return resolve(Buffer.concat(out));
      const msg = Buffer.concat(err).toString().trim().split("\n").filter(Boolean).slice(-2).join(" ");
      reject(new Error(/server version/i.test(msg)
        ? `pg_dump is older than the database (${msg}). Install a newer PostgreSQL version's tools.`
        : `pg_dump failed: ${msg || `exit code ${code}`}`));
    });
  });
}
