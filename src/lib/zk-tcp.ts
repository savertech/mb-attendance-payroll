// Minimal ZKTeco "standalone SDK" client over TCP port 4370: connect (with Comm Key), read the attendance log.
// Read-only: it never changes anything on the device. Replaces node-zklib, which cannot send a Comm Key.
import net from "node:net";
import type { ParsedPunch } from "./zk-import";

export const CMD = {
  CONNECT: 1000, EXIT: 1001, AUTH: 1102, PREPARE_DATA: 1500, DATA: 1501, FREE_DATA: 1502,
  DATA_WRRQ: 1503, DATA_RDY: 1504, GET_FREE_SIZES: 50,
  ACK_OK: 2000, ACK_ERROR: 2001, ACK_DATA: 2002, ACK_UNAUTH: 2005,
} as const;
const MAGIC = 0x7d825050; // 50 50 82 7d
const MAX_CHUNK = 0xffc0;
const MANILA_OFFSET_MS = 8 * 3600_000;

/** One's-complement 16-bit checksum over the 8-byte header (checksum field zero) and data. */
export function checksum(b: Buffer): number {
  let s = 0;
  for (let i = 0; i + 1 < b.length; i += 2) s += b.readUInt16LE(i);
  if (b.length % 2) s += b[b.length - 1];
  while (s >> 16) s = (s & 0xffff) + (s >> 16);
  return ~s & 0xffff;
}

export function packet(cmd: number, session: number, reply: number, data: Buffer = Buffer.alloc(0)): Buffer {
  const h = Buffer.alloc(8 + data.length);
  h.writeUInt16LE(cmd, 0);
  h.writeUInt16LE(session, 4);
  h.writeUInt16LE(reply, 6);
  data.copy(h, 8);
  h.writeUInt16LE(checksum(h), 2);
  const p = Buffer.alloc(8);
  p.writeUInt32LE(MAGIC, 0);
  p.writeUInt32LE(h.length, 4);
  return Buffer.concat([p, h]);
}

/** The Comm Key login token (same algorithm as ZKTeco's SDK and pyzk's make_commkey). */
export function commKey(key: number, session: number, ticks = 50): Buffer {
  let k = 0;
  for (let i = 0; i < 32; i++) k = key & (1 << i) ? ((k << 1) | 1) >>> 0 : (k << 1) >>> 0;
  k = (k + session) >>> 0;
  const a = Buffer.alloc(4);
  a.writeUInt32LE(k);
  const z = [0x5a, 0x4b, 0x53, 0x4f]; // "ZKSO"
  for (let i = 0; i < 4; i++) a[i] ^= z[i];
  const b = Buffer.alloc(4);
  b.writeUInt16LE(a.readUInt16LE(2), 0);
  b.writeUInt16LE(a.readUInt16LE(0), 2);
  const t = ticks & 0xff;
  return Buffer.from([b[0] ^ t, b[1] ^ t, t, b[3] ^ t]);
}

/** Device time (seconds since 2000 in a 31-day-month calendar, device clock = Manila) to an instant. */
export function decodeTime(t: number): Date {
  const second = t % 60; t = (t - second) / 60;
  const minute = t % 60; t = (t - minute) / 60;
  const hour = t % 24; t = (t - hour) / 24;
  const day = (t % 31) + 1; t = (t - (day - 1)) / 31;
  const month = t % 12; t = (t - month) / 12;
  return new Date(Date.UTC(t + 2000, month, day, hour, minute, second) - MANILA_OFFSET_MS);
}

/** Attendance records: 40-byte (user ID string) or 16-byte (numeric user ID) layouts. */
export function parseAttendance(data: Buffer, recordSize: number): ParsedPunch[] {
  const out: ParsedPunch[] = [];
  for (let o = 0; o + recordSize <= data.length; o += recordSize) {
    let userId: string, time: number;
    if (recordSize === 40) {
      userId = data.subarray(o + 2, o + 26).toString("latin1").split("\0")[0].trim();
      time = data.readUInt32LE(o + 27);
    } else if (recordSize === 16) {
      userId = String(data.readUInt32LE(o));
      time = data.readUInt32LE(o + 4);
    } else {
      // 8-byte: uid u16, status, time u32 at 3
      userId = String(data.readUInt16LE(o));
      time = data.readUInt32LE(o + 3);
    }
    if (userId && userId !== "0") out.push({ userId, time: decodeTime(time) });
  }
  return out;
}

interface Reply { cmd: number; session: number; data: Buffer }

export class ZkError extends Error {
  constructor(message: string, public kind: "unreachable" | "refused" | "auth" | "read") { super(message); }
}

export class ZkTcp {
  private sock: net.Socket | null = null;
  private buf = Buffer.alloc(0);
  private queue: Reply[] = [];
  private waiter: ((r: Reply | null) => void) | null = null;
  private session = 0;
  private reply = 0;
  private closed = false;

  constructor(private ip: string, private port = 4370, private timeoutMs = 10000) {}

  async connect(key = 0): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const s = net.connect({ host: this.ip, port: this.port });
      const t = setTimeout(() => { s.destroy(); reject(new ZkError("no answer", "unreachable")); }, this.timeoutMs);
      s.once("connect", () => { clearTimeout(t); resolve(); });
      s.once("error", (e: NodeJS.ErrnoException) => { clearTimeout(t); reject(new ZkError(e.code ?? e.message, "unreachable")); });
      s.on("data", (d) => this.onData(d));
      s.on("close", () => { this.closed = true; this.flush(null); });
      this.sock = s;
    });
    const r = await this.cmd(CMD.CONNECT);
    this.session = r.session;
    if (r.cmd === CMD.ACK_OK) return;
    // Comm Key set (ACK_UNAUTH), or newer firmware that answers 6001: log in.
    const a = await this.cmd(CMD.AUTH, commKey(key, this.session));
    if (a.cmd === CMD.ACK_OK) return;
    if (r.cmd === CMD.ACK_UNAUTH || a.cmd === CMD.ACK_UNAUTH) throw new ZkError("the Comm Key is wrong", "auth");
    throw new ZkError(`the device refused the connection (reply ${r.cmd}/${a.cmd})`, "refused");
  }

  /** Users and log counts from GET_FREE_SIZES, or null if the device won't say. */
  async sizes(): Promise<{ users: number; logs: number } | null> {
    const r = await this.cmd(CMD.GET_FREE_SIZES);
    if (r.cmd !== CMD.ACK_OK || r.data.length < 36) return null;
    return { users: r.data.readInt32LE(16), logs: r.data.readInt32LE(32) };
  }

  async attendance(logCount: number | null): Promise<ParsedPunch[]> {
    await this.cmd(CMD.FREE_DATA);
    const raw = await this.readBuffer(Buffer.from([0x01, 0x0d, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]));
    await this.cmd(CMD.FREE_DATA).catch(() => null);
    if (raw.length < 4) return [];
    const total = raw.readUInt32LE(0);
    const body = raw.subarray(4, 4 + total);
    let size = logCount && logCount > 0 && total % logCount === 0 ? total / logCount : 0;
    if (![8, 16, 40].includes(size)) size = total % 40 === 0 ? 40 : total % 16 === 0 ? 16 : 8;
    return parseAttendance(body, size);
  }

  async disconnect(): Promise<void> {
    if (!this.sock || this.closed) return;
    try { this.send(CMD.EXIT); await this.next(1500); } catch { /* ignore */ }
    this.sock.destroy();
  }

  // ---- internals ----
  private onData(d: Buffer) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      if (this.buf.readUInt32LE(0) !== MAGIC) { this.buf = Buffer.alloc(0); return; }
      const len = this.buf.readUInt32LE(4);
      if (this.buf.length < 8 + len) return;
      const body = this.buf.subarray(8, 8 + len);
      this.buf = this.buf.subarray(8 + len);
      if (body.length < 8) continue;
      this.flush({ cmd: body.readUInt16LE(0), session: body.readUInt16LE(4), data: Buffer.from(body.subarray(8)) });
    }
  }
  private flush(r: Reply | null) {
    if (this.waiter) { const w = this.waiter; this.waiter = null; w(r); } else if (r) this.queue.push(r);
  }
  private next(ms = this.timeoutMs): Promise<Reply | null> {
    if (this.queue.length) return Promise.resolve(this.queue.shift()!);
    if (this.closed) return Promise.resolve(null);
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.waiter = null; resolve(null); }, ms);
      this.waiter = (r) => { clearTimeout(t); resolve(r); };
    });
  }
  private send(cmd: number, data?: Buffer) {
    this.sock!.write(packet(cmd, this.session, this.reply, data));
    this.reply = (this.reply + 1) % 0xffff;
  }
  private async cmd(cmd: number, data?: Buffer): Promise<Reply> {
    this.queue = [];
    this.send(cmd, data);
    const r = await this.next();
    if (!r) throw new ZkError(this.closed ? "the device closed the connection" : "no answer", "read");
    return r;
  }
  /** Ask for a data set; small ones come back as DATA, large ones in chunks. */
  private async readBuffer(request: Buffer): Promise<Buffer> {
    const r = await this.cmd(CMD.DATA_WRRQ, request);
    if (r.cmd === CMD.DATA) return r.data;
    if (r.cmd !== CMD.ACK_OK && r.cmd !== CMD.PREPARE_DATA) throw new ZkError(`the device refused to send its log (reply ${r.cmd})`, "refused");
    if (r.data.length < 5) throw new ZkError("the device sent no log size", "read");
    const size = r.data.readUInt32LE(1);
    const parts: Buffer[] = [];
    for (let start = 0; start < size; start += MAX_CHUNK) parts.push(await this.readChunk(start, Math.min(MAX_CHUNK, size - start)));
    return Buffer.concat(parts);
  }
  private async readChunk(start: number, size: number): Promise<Buffer> {
    const req = Buffer.alloc(8);
    req.writeInt32LE(start, 0);
    req.writeInt32LE(size, 4);
    this.queue = [];
    this.send(CMD.DATA_RDY, req);
    const parts: Buffer[] = [];
    let got = 0;
    for (;;) {
      const r = await this.next();
      if (!r) throw new ZkError("the log transfer stopped", "read");
      if (r.cmd === CMD.DATA) {
        parts.push(r.data);
        got += r.data.length;
        if (got >= size) { await this.next(1000); break; } // trailing ACK_OK, if any
      } else if (r.cmd === CMD.PREPARE_DATA) {
        continue;
      } else if (r.cmd === CMD.ACK_OK) {
        if (got >= size || got > 0) break;
      } else {
        throw new ZkError(`the device stopped sending its log (reply ${r.cmd})`, "read");
      }
    }
    return Buffer.concat(parts).subarray(0, size);
  }
}
