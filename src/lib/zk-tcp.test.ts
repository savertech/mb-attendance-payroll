import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { checksum, CMD, commKey, decodeTime, packet, parseAttendance, ZkTcp } from "./zk-tcp";

const enc = (y: number, mo: number, d: number, h: number, mi: number, s: number) =>
  ((((y - 2000) * 12 + (mo - 1)) * 31 + (d - 1)) * 24 * 3600) + h * 3600 + mi * 60 + s;

describe("protocol helpers", () => {
  it("checksums CONNECT like the device expects", () => {
    const p = packet(CMD.CONNECT, 0, 0);
    expect(p.readUInt16LE(10)).toBe(0xfc17);
    expect(checksum(Buffer.from([0xff, 0xff, 0x02, 0x00]))).toBe(0xfffd); // carry folds back in
  });
  it("makes the Comm Key token like ZKTeco's SDK", () => {
    expect(commKey(0, 48470).toString("hex")).toBe("617d32c4");
    expect(commKey(123456, 48470).toString("hex")).toBe("297f3244");
  });
  it("reads device times as Manila time", () => {
    expect(decodeTime(enc(2026, 12, 10, 8, 5, 9)).toISOString()).toBe("2026-12-10T00:05:09.000Z");
  });
  it("parses 40-byte records with long user IDs", () => {
    const b = Buffer.alloc(80);
    b.write("1006", 2, "latin1"); b.writeUInt32LE(enc(2026, 12, 10, 17, 0, 0), 27);
    b.write("123456789012", 42, "latin1"); b.writeUInt32LE(enc(2026, 12, 11, 7, 58, 0), 67);
    expect(parseAttendance(b, 40).map((p) => [p.userId, p.time.toISOString()])).toEqual([
      ["1006", "2026-12-10T09:00:00.000Z"], ["123456789012", "2026-12-10T23:58:00.000Z"],
    ]);
  });
});

// A fake device: optional Comm Key, sends the log in several chunks like large real logs.
function fakeDevice(opts: { key?: number; records: number; firmware6001?: boolean }) {
  const recs = Buffer.alloc(40 * opts.records);
  for (let i = 0; i < opts.records; i++) {
    recs.write(String(1000 + (i % 50)), i * 40 + 2, "latin1");
    recs.writeUInt32LE(enc(2026, 12, 1, 8, 0, 0) + i * 60, i * 40 + 27);
  }
  const full = Buffer.concat([Buffer.alloc(4), recs]);
  full.writeUInt32LE(recs.length, 0);
  const session = 0x4321;
  const server = net.createServer((s) => {
    let authed = opts.key == null && !opts.firmware6001;
    let buf = Buffer.alloc(0);
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(4)) {
        const len = buf.readUInt32LE(4); const body = buf.subarray(8, 8 + len); buf = buf.subarray(8 + len);
        const cmd = body.readUInt16LE(0), reply = body.readUInt16LE(6), data = body.subarray(8);
        const send = (c: number, d?: Buffer) => s.write(packet(c, session, reply, d));
        if (cmd === CMD.CONNECT) { send(authed ? CMD.ACK_OK : opts.firmware6001 ? 6001 : CMD.ACK_UNAUTH); continue; }
        if (cmd === CMD.AUTH) {
          const ok = !opts.firmware6001 && data.equals(commKey(opts.key ?? 0, session));
          authed = ok; send(ok ? CMD.ACK_OK : opts.firmware6001 ? 2032 : CMD.ACK_UNAUTH); continue;
        }
        if (!authed) { send(opts.firmware6001 ? 2032 : CMD.ACK_UNAUTH); continue; }
        if (cmd === CMD.GET_FREE_SIZES) { const f = Buffer.alloc(80); f.writeInt32LE(50, 16); f.writeInt32LE(opts.records, 32); send(CMD.ACK_OK, f); continue; }
        if (cmd === CMD.DATA_WRRQ) { const r = Buffer.alloc(9); r.writeUInt32LE(full.length, 1); send(CMD.ACK_OK, r); continue; }
        if (cmd === CMD.DATA_RDY) {
          const start = data.readInt32LE(0), size = data.readInt32LE(4);
          const chunk = full.subarray(start, start + size);
          const h = Buffer.alloc(8); h.writeUInt32LE(size, 0); send(CMD.PREPARE_DATA, h);
          for (let o = 0; o < chunk.length; o += 10000) send(CMD.DATA, chunk.subarray(o, o + 10000)); // split DATA packets
          send(CMD.ACK_OK); continue;
        }
        send(CMD.ACK_OK);
      }
    });
  });
  return new Promise<{ port: number; close: () => void }>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close() })));
}

describe("ZkTcp against a fake device", () => {
  let close = () => {};
  afterEach(() => close());

  it("logs in with the Comm Key and reads a log larger than one chunk", async () => {
    const dev = await fakeDevice({ key: 123456, records: 3000 }); // 120 KB: two chunks
    close = dev.close;
    const zk = new ZkTcp("127.0.0.1", dev.port, 3000);
    await zk.connect(123456);
    const info = await zk.sizes();
    const punches = await zk.attendance(info?.logs ?? null);
    await zk.disconnect();
    expect(info).toEqual({ users: 50, logs: 3000 });
    expect(punches).toHaveLength(3000);
    expect(punches[0]).toEqual({ userId: "1000", time: new Date("2026-12-01T00:00:00.000Z") });
    expect(punches[2999].userId).toBe("1049");
  });

  it("works without a Comm Key", async () => {
    const dev = await fakeDevice({ records: 2 });
    close = dev.close;
    const zk = new ZkTcp("127.0.0.1", dev.port, 3000);
    await zk.connect();
    expect(await zk.attendance(2)).toHaveLength(2);
    await zk.disconnect();
  });

  it("says when the Comm Key is wrong", async () => {
    const dev = await fakeDevice({ key: 123456, records: 1 });
    close = dev.close;
    const zk = new ZkTcp("127.0.0.1", dev.port, 3000);
    await expect(zk.connect(111)).rejects.toMatchObject({ kind: "auth" });
    await zk.disconnect();
  });

  it("says when the firmware refuses (6001 / 2032)", async () => {
    const dev = await fakeDevice({ records: 1, firmware6001: true });
    close = dev.close;
    const zk = new ZkTcp("127.0.0.1", dev.port, 3000);
    await expect(zk.connect(0)).rejects.toMatchObject({ kind: "refused" });
    await zk.disconnect();
  });
});
