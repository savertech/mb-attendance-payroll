// `npm start`: runs the app (next start) and, next to it, an HTTPS entry for biometric devices.
// Some ZKTeco firmware (e.g. MB10-VL, push 3.0.6) only pushes over HTTPS and has no switch to turn it off. This opens a
// TLS port (ADMS_HTTPS_PORT, default 3443; 0 = off) with a self-signed certificate in .adms-cert/ and forwards every
// connection, decrypted, to the app's own HTTP port (PORT, default 3000). Set that port as the Server Port on such devices.
import { spawn, execFileSync } from "node:child_process";
import { createPublicKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))); // fileURLToPath copes with spaces in the folder name
process.chdir(root);

// ---------- The app ----------
const next = spawn(process.execPath, [path.join("node_modules", "next", "dist", "bin", "next"), "start", ...process.argv.slice(2)], { stdio: "inherit" });
next.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => next.kill(sig));

// ---------- HTTPS entry for devices ----------
// the app's port: -p / --port on the command line wins over PORT, as it does for next start
function portArg(args) {
  for (let i = 0; i < args.length; i++) {
    const m = /^(?:-p|--port)(?:=(\d+))?$/.exec(args[i]);
    if (m) return Number(m[1] ?? args[i + 1]);
  }
  return NaN;
}
const appPort = portArg(process.argv.slice(2)) || Number(process.env.PORT) || 3000;
const httpsPort = process.env.ADMS_HTTPS_PORT === undefined || process.env.ADMS_HTTPS_PORT === "" ? 3443 : Number(process.env.ADMS_HTTPS_PORT);

// A self-signed certificate made with Node alone, for PCs without openssl (e.g. Windows without Git).
function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  const n = body.length;
  const len = n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : n < 0x10000 ? Buffer.from([0x82, n >> 8, n & 255]) : Buffer.from([0x83, n >> 16, (n >> 8) & 255, n & 255]);
  return Buffer.concat([Buffer.from([tag]), len, body]);
}
function nodeCertificate(keyFile, certFile) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const seq = (...p) => der(0x30, ...p);
  const oid = (bytes) => der(0x06, Buffer.from(bytes));
  const sha256Rsa = seq(oid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]), Buffer.from([0x05, 0x00]));
  const name = seq(der(0x31, seq(oid([0x55, 0x04, 0x03]), der(0x0c, Buffer.from("mb-attendance")))));
  const utc = (d) => der(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, "").slice(2, 14) + "Z"));
  const from = new Date(Date.now() - 86400000), to = new Date(from.getTime() + 3650 * 86400000);
  const serial = randomBytes(8); serial[0] &= 0x7f; serial[0] |= 0x01;
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, serial), sha256Rsa, name, seq(utc(from), utc(to)), name,
    createPublicKey(privateKey).export({ type: "spki", format: "der" }),
  );
  const signature = sign("sha256", tbs, privateKey);
  const cert = seq(tbs, sha256Rsa, der(0x03, Buffer.from([0]), signature));
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }));
  writeFileSync(certFile, `-----BEGIN CERTIFICATE-----\n${cert.toString("base64").match(/.{1,64}/g).join("\n")}\n-----END CERTIFICATE-----\n`);
}

function certificate() {
  const dir = path.join(root, ".adms-cert");
  const key = path.join(dir, "key.pem"), cert = path.join(dir, "cert.pem");
  if (!existsSync(key) || !existsSync(cert)) {
    mkdirSync(dir, { recursive: true });
    const tools = ["openssl", "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe", "C:\\Program Files\\Git\\usr\\bin\\openssl.exe"];
    const args = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "3650", "-subj", "/CN=mb-attendance", "-keyout", key, "-out", cert];
    for (const tool of tools) {
      try {
        execFileSync(tool, args, { stdio: "ignore" });
        if (existsSync(key) && existsSync(cert)) break;
      } catch { /* try the next one */ }
    }
    if (!existsSync(key) || !existsSync(cert)) {
      try { nodeCertificate(key, cert); } catch (e) { console.warn(`[adms-https] could not make a certificate: ${e.message}`); }
    }
  }
  if (!existsSync(key) || !existsSync(cert)) return null;
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

if (httpsPort > 0) {
  const pair = certificate();
  if (!pair) {
    console.warn("[adms-https] no certificate in .adms-cert/; HTTPS entry for devices is off.");
  } else {
    // Old device firmware may only offer TLS 1.0 and old ciphers, so allow them on this port only.
    const server = tls.createServer({ ...pair, minVersion: "TLSv1", ciphers: "DEFAULT:@SECLEVEL=0" }, (client) => {
      const app = net.connect(appPort, "127.0.0.1");
      client.pipe(app).pipe(client);
      client.on("error", () => app.destroy());
      app.on("error", () => client.destroy());
    });
    server.on("tlsClientError", () => {});
    server.on("error", (e) => console.warn(`[adms-https] could not open port ${httpsPort}: ${e.code ?? e.message}`));
    server.listen(httpsPort, () => console.log(`   - HTTPS devices: Server Port ${httpsPort}`));
  }
}
