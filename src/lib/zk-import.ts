// Parse ZKTeco attendance exports into punches.
// Supported:
//  - USB download "attlog.dat" / "<SN>_attlog.dat" (tab or space separated: userId, "YYYY-MM-DD HH:MM:SS", state, verify, ...)
//  - ADMS push body for table=ATTLOG (same line format)
//  - CSV / Excel exports from ZKTeco software (ZKTime, ZKBio, device "Attendance Record" export):
//    a header row with a user/ID column and either a combined date-time column or separate date and time columns.
// Device times are Manila local time.

export interface ParsedPunch {
  userId: string;
  time: Date;
}

export interface ParseResult {
  punches: ParsedPunch[];
  skipped: { line: number; text: string }[];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Parse a local Manila date-time in common ZKTeco formats. */
export function parseLocalDateTime(dateStr: string, timeStr?: string): Date | null {
  const s = (timeStr ? `${dateStr.trim()} ${timeStr.trim()}` : dateStr.trim()).replace(/\s+/g, " ");
  // YYYY-MM-DD or YYYY/MM/DD, then H:MM[:SS] [AM|PM]
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  let y: number, mo: number, d: number;
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    // MM/DD/YYYY (PH/US exports) or DD-MM-YYYY when the first part is > 12
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (!m) return null;
    const a = Number(m[1]), b = Number(m[2]);
    [y, mo, d] = a > 12 ? [Number(m[3]), b, a] : [Number(m[3]), a, b];
  }
  let h = Number(m[4]);
  const mi = Number(m[5]), sec = Number(m[6] ?? 0), ap = m[7]?.toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;
  const t = new Date(`${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(sec)}+08:00`);
  if (isNaN(t.getTime())) return null;
  // Reject impossible dates such as Feb 31 (Date would roll them over).
  const back = new Date(t.getTime() + 8 * 3600_000);
  return back.getUTCMonth() + 1 === mo && back.getUTCDate() === d ? t : null;
}

/** Newer firmware sends "PIN=1006\tDateTime=2026-12-11 08:01:22\t..." (or pin=/time=) instead of plain columns. */
function keyValuePunch(line: string): ParsedPunch | null {
  if (!line.includes("=")) return null;
  const f = new Map<string, string>();
  for (const part of line.split("\t")) {
    const eq = part.indexOf("=");
    if (eq > 0) f.set(part.slice(0, eq).trim().toLowerCase(), part.slice(eq + 1).trim());
  }
  const userId = f.get("pin") ?? f.get("userid") ?? f.get("user_id");
  const when = f.get("datetime") ?? f.get("time") ?? f.get("checktime");
  const time = when ? parseLocalDateTime(when) : null;
  return userId && time ? { userId, time } : null;
}

/** attlog.dat / ADMS ATTLOG lines. */
export function parseAttLog(text: string): ParseResult {
  const punches: ParsedPunch[] = [];
  const skipped: ParseResult["skipped"] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim().replace(/^ATTLOG\s+/i, "");
    if (!line) return;
    const kv = keyValuePunch(line);
    if (kv) return void punches.push(kv);
    const m = line.match(/^(\S+)[\t ]+(\d{4}-\d{1,2}-\d{1,2})[\t ]+(\d{1,2}:\d{2}(?::\d{2})?)/);
    const time = m ? parseLocalDateTime(m[2], m[3]) : null;
    if (!m || !time) skipped.push({ line: i + 1, text: line.slice(0, 120) });
    else punches.push({ userId: m[1], time });
  });
  return { punches, skipped };
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, "");
const ID_HEADERS = ["acno", "userid", "pin", "enrollno", "enrollnumber", "personid", "personnelid", "employeeid", "empid", "id", "no", "badgenumber", "employeeno"];
const DATETIME_HEADERS = ["datetime", "time", "checktime", "punchtime", "attendancetime", "recordtime", "timestamp"];
const DATE_HEADERS = ["date", "attendancedate", "punchdate"];
const TIMEONLY_HEADERS = ["time", "punchtime", "clocktime"];

/** Rows from a CSV or spreadsheet (first non-empty row with recognizable headers is the header). */
export function parseTable(rows: string[][]): ParseResult {
  const punches: ParsedPunch[] = [];
  const skipped: ParseResult["skipped"] = [];
  let hdr = -1, idCol = -1, dtCol = -1, dCol = -1, tCol = -1;
  for (let r = 0; r < Math.min(rows.length, 15) && hdr < 0; r++) {
    const h = rows[r].map((c) => norm(String(c ?? "")));
    const find = (names: string[]) => names.map((n) => h.indexOf(n)).find((i) => i >= 0) ?? -1;
    const id = find(ID_HEADERS);
    const date = find(DATE_HEADERS);
    const timeOnly = find(TIMEONLY_HEADERS);
    const dt = find(DATETIME_HEADERS);
    if (id >= 0 && (dt >= 0 || (date >= 0 && timeOnly >= 0))) {
      hdr = r; idCol = id;
      if (date >= 0 && timeOnly >= 0 && date !== timeOnly) { dCol = date; tCol = timeOnly; } else dtCol = dt;
    }
  }
  if (hdr < 0) {
    // No header: maybe an attlog in disguise (ID, date-time, ...).
    return parseAttLog(rows.map((r) => r.join("\t")).join("\n"));
  }
  for (let r = hdr + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !String(c ?? "").trim())) continue;
    const id = String(row[idCol] ?? "").trim().replace(/\.0$/, "");
    const time = dtCol >= 0 ? parseLocalDateTime(String(row[dtCol] ?? "")) : parseSplit(String(row[dCol] ?? ""), String(row[tCol] ?? ""));
    if (!id || !time) skipped.push({ line: r + 1, text: row.join(", ").slice(0, 120) });
    else punches.push({ userId: id, time });
  }
  return { punches, skipped };
}

/** Separate date and time cells; Excel may add 00:00:00 to dates and 1899-12-30 to times. */
function parseSplit(dateCell: string, timeCell: string): Date | null {
  const date = dateCell.trim().split(/\s+/)[0];
  const time = timeCell.trim().match(/(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)$/i)?.[1];
  return date && time ? parseLocalDateTime(date, time) : null;
}

/** Minimal CSV parser (quotes, commas, semicolons or tabs). */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Excel cell values to strings; Excel dates come back as Date objects in UTC "wall clock". */
export function cellToString(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) {
    // exceljs gives the sheet's wall-clock time as if it were UTC.
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}:${pad(v.getUTCSeconds())}`;
  }
  if (typeof v === "object") {
    const o = v as { text?: string; result?: unknown; richText?: { text: string }[] };
    if (o.richText) return o.richText.map((t) => t.text).join("");
    if (o.text) return o.text;
    if (o.result !== undefined) return cellToString(o.result);
  }
  return String(v);
}

export function parseByName(name: string, text: string): ParseResult {
  const lower = name.toLowerCase();
  if (lower.endsWith(".csv")) return parseTable(parseCsv(text));
  // .dat, .txt and anything else: try attlog lines first, fall back to a table.
  const att = parseAttLog(text);
  if (att.punches.length > 0 && att.punches.length >= att.skipped.length) return att;
  const tab = parseTable(parseCsv(text));
  return tab.punches.length > att.punches.length ? tab : att;
}
