"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import ExcelJS from "exceljs";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { cellToString, parseByName, parseTable, type ParseResult } from "@/lib/zk-import";
import { insertPunches } from "@/lib/punch-store";

export interface FileOutcome {
  file: string;
  error?: string;
  received?: number;
  inserted?: number;
  duplicates?: number;
  skipped?: number;
  skippedSample?: string[];
  unknownUserIds?: string[];
  from?: string | null;
  to?: string | null;
}

const MAX_BYTES = 10 * 1024 * 1024;

function decodeText(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString("utf8");
  return buf.toString("utf8");
}

async function parseFile(name: string, buf: Buffer): Promise<ParseResult> {
  if (name.toLowerCase().endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    let best: ParseResult = { punches: [], skipped: [] };
    wb.eachSheet((ws) => {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: true }, (row) => {
        const vals = row.values as unknown[]; // 1-based
        rows.push(vals.slice(1).map(cellToString));
      });
      const r = parseTable(rows);
      if (r.punches.length > best.punches.length) best = r;
    });
    return best;
  }
  if (name.toLowerCase().endsWith(".xls")) {
    throw new Error("Old .xls format: open it in Excel and save as .xlsx or .csv, then upload again.");
  }
  return parseByName(name, decodeText(buf));
}

export async function importAction(_prev: FileOutcome[] | null, formData: FormData): Promise<FileOutcome[]> {
  const user = await verifySession((await cookies()).get(SESSION_COOKIE)?.value).catch(() => null);
  if (!user) return [{ file: "", error: "Your session expired. Sign in again." }];
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return [{ file: "", error: "Choose at least one file." }];
  const out: FileOutcome[] = [];
  for (const f of files) {
    if (f.size > MAX_BYTES) { out.push({ file: f.name, error: "File is larger than 10 MB." }); continue; }
    try {
      const parsed = await parseFile(f.name, Buffer.from(await f.arrayBuffer()));
      if (parsed.punches.length === 0) {
        out.push({ file: f.name, error: "No attendance records found. Is this an attendance log export?", skipped: parsed.skipped.length, skippedSample: parsed.skipped.slice(0, 3).map((s) => `line ${s.line}: ${s.text}`) });
        continue;
      }
      const s = await insertPunches(parsed.punches, { deviceId: null, source: "import", method: "usb", note: `Imported from ${f.name} by ${user}` });
      out.push({
        file: f.name, received: s.received, inserted: s.inserted, duplicates: s.duplicates,
        skipped: parsed.skipped.length, skippedSample: parsed.skipped.slice(0, 3).map((x) => `line ${x.line}: ${x.text}`),
        unknownUserIds: s.unknownUserIds, from: s.from?.toISOString() ?? null, to: s.to?.toISOString() ?? null,
      });
    } catch (e) {
      out.push({ file: f.name, error: e instanceof Error ? e.message : "Could not read this file." });
    }
  }
  revalidatePath("/import");
  return out;
}
