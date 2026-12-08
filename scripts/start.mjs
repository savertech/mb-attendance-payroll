// `npm start`: runs the app (next start) and, next to it, an HTTPS entry for biometric devices.
// Some ZKTeco firmware (e.g. MB10-VL, push 3.0.6) only pushes over HTTPS and has no switch to turn it off. This opens a
// TLS port (ADMS_HTTPS_PORT, default 3443; 0 = off) with a self-signed certificate in .adms-cert/ and forwards every
// connection, decrypted, to the app's own HTTP port (PORT, default 3000). Set that port as the Server Port on such devices.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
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
const appPort = Number(process.env.PORT) || 3000;
const httpsPort = process.env.ADMS_HTTPS_PORT === undefined ? 3443 : Number(process.env.ADMS_HTTPS_PORT);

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
  }
  if (!existsSync(key) || !existsSync(cert)) return null;
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

if (httpsPort > 0) {
  const pair = certificate();
  if (!pair) {
    console.warn("[adms-https] no certificate (openssl not found to create .adms-cert/); HTTPS entry for devices is off.");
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
