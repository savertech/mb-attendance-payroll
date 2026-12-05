#!/usr/bin/env node
// Pull the attendance log from ZKTeco devices on the store's local network and save it as attlog files
// you can upload on the Import page. Use this for devices without the Cloud Server (ADMS) setting.
//
// Run on a PC on the same network as the device:
//   node scripts/zk-pull.mjs 192.168.1.201 [192.168.1.202 ...]
// Optional: PORT=4370 (default). Files are written to ./zk-downloads/
//
// Device times are taken as the device clock (Philippine time), exactly as the USB download would show them.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ZKLib = require("node-zklib");

const ips = process.argv.slice(2);
if (ips.length === 0) {
  console.error("Usage: node scripts/zk-pull.mjs <device-ip> [more-ips...]");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 4370);
const pad = (n) => String(n).padStart(2, "0");
// node-zklib builds Dates from the device clock in this PC's time zone; print them back in the same zone.
const local = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

mkdirSync("zk-downloads", { recursive: true });
let failed = 0;
for (const ip of ips) {
  const zk = new ZKLib(ip, port, 15000, 5000);
  try {
    await zk.createSocket();
    const info = await zk.getInfo().catch(() => null);
    const { data } = await zk.getAttendances();
    const lines = data.map((r) => `${r.deviceUserId}\t${local(new Date(r.recordTime))}\t0\t1\t0\t0`);
    const stamp = local(new Date()).replace(/[: ]/g, "-");
    const file = `zk-downloads/attlog-${ip.replace(/\./g, "_")}-${stamp}.dat`;
    writeFileSync(file, lines.join("\r\n") + "\r\n");
    console.log(`${ip}: ${data.length} records${info ? ` (device has ${info.logCounts} logs, ${info.userCounts} users)` : ""} -> ${file}`);
  } catch (e) {
    failed++;
    console.error(`${ip}: could not read device (${e?.err?.message ?? e?.message ?? JSON.stringify(e)}). Check the IP, that the PC is on the same network, and port ${port}.`);
  } finally {
    await zk.disconnect().catch(() => {});
  }
}
process.exit(failed ? 1 : 0);
