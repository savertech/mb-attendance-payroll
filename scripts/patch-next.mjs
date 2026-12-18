// Runs after every `npm install` / `npm ci` (package.json "postinstall").
//
// Next.js 15.5 bug: with a Node.js middleware (src/middleware.ts), the server copies a POST body for the
// middleware and then calls `requestData.body.finalize()` without waiting for it. When a form arrives in
// more than one network packet (phones, slower Wi-Fi), the page starts reading the request before the body
// is put back, so the first fields of the form are lost. On Schedule that is the store, and the save was
// refused with "can't schedule that store". Waiting for finalize() fixes it. Safe to run more than once.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const file = path.join(root, "node_modules", "next", "dist", "server", "next-server.js");
const BAD = "requestData.body.finalize();";
const GOOD = "await requestData.body.finalize();";

if (!existsSync(file)) {
  console.warn("[patch-next] next-server.js not found; skipped.");
} else {
  const src = readFileSync(file, "utf8");
  const fixed = src.replaceAll(GOOD, "\0").replaceAll(BAD, GOOD).replaceAll("\0", GOOD);
  if (fixed !== src) {
    writeFileSync(file, fixed);
    console.log("[patch-next] fixed form posts losing their first fields (await body.finalize).");
  } else if (src.includes(GOOD)) {
    console.log("[patch-next] already applied.");
  } else {
    console.warn("[patch-next] pattern not found; Next.js changed. Check that form posts still arrive whole.");
  }
}
