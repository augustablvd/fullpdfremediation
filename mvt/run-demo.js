#!/usr/bin/env node
/**
 * One-command LiftLab demo.
 *
 *     npm run demo                                   # http://localhost:8000
 *     node run-demo.js --port 9000
 *     node run-demo.js --public-url https://abc.trycloudflare.com   # share via a tunnel
 *         (public mode: a random admin password unless LIFTLAB_ADMIN_PASSWORD is set,
 *          and no page snapshots from private network addresses)
 *     node run-demo.js --reset                       # wipe demo data and start fresh
 *
 * Starts the dashboard, seeds a demo site with simulated results, and serves a fake
 * client website at /demo/ that has the LiftLab snippet installed.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const { values: args } = parseArgs({
  options: {
    // Hosting platforms (Render, Railway, Heroku-style) tell the app its port and address.
    port: { type: "string", default: process.env.PORT || "8000" },
    host: { type: "string", default: "127.0.0.1" }, // use 0.0.0.0 to allow other machines on your network
    "public-url": { type: "string" },
    reset: { type: "boolean", default: false },
    "no-browser": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});
if (args.help) {
  console.log("Usage: node run-demo.js [--port 8000] [--host 127.0.0.1] [--public-url URL] [--reset] [--no-browser]");
  process.exit(0);
}

if (!fs.existsSync(path.join(ROOT, "node_modules", "express"))) {
  console.log("Installing dependencies (first run)…");
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const r = spawn(npm, ["install", "--no-audit", "--no-fund"], { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
  await new Promise((resolve, reject) => r.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("npm install failed")))));
}

const dbPath = path.join(ROOT, "demo.db");
if (args.reset) for (const s of ["", "-wal", "-shm"]) fs.rmSync(dbPath + s, { force: true });

const port = parseInt(args.port, 10);
const pub = (args["public-url"] || process.env.LIFTLAB_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL
  || `http://localhost:${port}`).replace(/\/+$/, "");
// Shared through a tunnel or a server rather than only on this computer?
const isPublic = !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(pub);
process.env.LIFTLAB_DATABASE_URL ||= dbPath;
process.env.LIFTLAB_ADMIN_EMAIL ||= "admin@demo.local";
// The well-known demo password is only for local use. Shared demos get a random one.
const choseOwnPassword = !!process.env.LIFTLAB_ADMIN_PASSWORD;
process.env.LIFTLAB_ADMIN_PASSWORD ||= isPublic ? crypto.randomBytes(9).toString("base64url") : "liftlab-demo";
process.env.LIFTLAB_SECRET_KEY ||= isPublic ? crypto.randomBytes(32).toString("hex") : "demo-only-secret-change-me";
process.env.LIFTLAB_PUBLIC_URL = pub;
process.env.LIFTLAB_SERVE_DEMO = "1";
// Locally, let Claude and "Load current HTML" read the demo pages on localhost. Never when shared:
// anyone signed in could use it to reach machines on your network.
if (!isPublic) process.env.LIFTLAB_ALLOW_PRIVATE_FETCH ||= "1";

// Answer at once with a "warming up" page while the demo data is built. On small cloud
// instances seeding can take 20+ seconds, and a host like Render returns 502 Bad Gateway
// if nothing is listening yet. The real app takes over the same socket when it's ready.
const WARMING = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="3"><title>Starting LiftLab…</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f7f9ff;color:#0f1a33}
.b{text-align:center}.s{width:28px;height:28px;margin:0 auto 14px;border:3px solid #c9d6ff;border-top-color:#2457f5;border-radius:50%;animation:r 1s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}p{color:#55607a;margin:4px 0 0}</style></head>
<body><div class="b"><div class="s"></div><strong>Starting the LiftLab demo…</strong><p>This page reloads by itself in a few seconds.</p></div></body></html>`;
const warming = (req, res) => {
  if (req.url === "/healthz") { res.writeHead(503, { "content-type": "text/plain" }); return res.end("starting"); }
  res.writeHead(503, { "content-type": "text/html; charset=utf-8", "retry-after": "3", "cache-control": "no-store" });
  res.end(WARMING);
};
const server = http.createServer(warming);
await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, args.host, resolve); });

// Imported after the environment is set so the settings pick it up.
const { connect } = await import("./src/db.js");
const { seed } = await import("./scripts/seed-demo.js");
const { createApp, initAdmin } = await import("./src/app.js");

await connect();
const key = await seed();
if (isPublic) {
  // An existing demo.db may still hold the local password: replace it.
  const { db } = await import("./src/db.js");
  const { hashPassword } = await import("./src/security.js");
  await db("users").where({ email: process.env.LIFTLAB_ADMIN_EMAIL.toLowerCase() })
    .update({ password_hash: hashPassword(process.env.LIFTLAB_ADMIN_PASSWORD) });
}
await initAdmin();
const app = createApp();
server.off("request", warming);
server.on("request", app);

const email = process.env.LIFTLAB_ADMIN_EMAIL;
const password = process.env.LIFTLAB_ADMIN_PASSWORD;
console.log(`
  ┌──────────────────────────────────────────────────────────────────
  │  LiftLab demo is running
  │
  │  Dashboard     ${pub}/            login ${email} / ${password}
  │  Client site   ${pub}/demo/                (homepage A/B/n test)
  │                ${pub}/demo/pricing.html    (multivariate test)
  │  Debug view    ${pub}/demo/?ll_debug=1
  │  Force a variation   ${pub}/demo/?ll_force=1:c
  │
  │  Site key: ${key}.   Claude features need ANTHROPIC_API_KEY set.
  │  Each new browser (or private window) is a new visitor.  Ctrl+C to stop.${isPublic ? `
  │
  │  SHARED MODE: anyone with the link can see the demo site.
  │  ${choseOwnPassword ? "Using the admin password you set." : "A new random admin password was made for this run (shown above)."}
  │  Give other people a viewer account instead (Admin → Users), not this login.` : ""}
  └──────────────────────────────────────────────────────────────────
`);

if (!args["no-browser"]) {
  const open = (url) => {
    const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
    const argv = process.platform === "win32" ? ["/c", "start", "", url] : [url];
    try {
      spawn(cmd, argv, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
    } catch { /* no browser available */ }
  };
  // Tunnels can take a few seconds to start forwarding, so open the local address.
  const local = `http://localhost:${port}`;
  open(`${isPublic ? local : pub}/demo/?ll_debug=1`);
  open(`${isPublic ? local : pub}/`);
}
