#!/usr/bin/env node
/**
 * One-command LiftLab demo.
 *
 *     npm run demo                                   # http://localhost:8000
 *     node run-demo.js --port 9000
 *     node run-demo.js --public-url https://abc.trycloudflare.com   # share via a tunnel
 *     node run-demo.js --reset                       # wipe demo data and start fresh
 *
 * Starts the dashboard, seeds a demo site with simulated results, and serves a fake
 * client website at /demo/ that has the LiftLab snippet installed.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const { values: args } = parseArgs({
  options: {
    port: { type: "string", default: "8000" },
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
const pub = (args["public-url"] || `http://localhost:${port}`).replace(/\/+$/, "");
process.env.LIFTLAB_DATABASE_URL ||= dbPath;
process.env.LIFTLAB_ADMIN_EMAIL ||= "admin@demo.local";
process.env.LIFTLAB_ADMIN_PASSWORD ||= "liftlab-demo";
process.env.LIFTLAB_SECRET_KEY ||= "demo-only-secret-change-me";
process.env.LIFTLAB_PUBLIC_URL = pub;
process.env.LIFTLAB_SERVE_DEMO = "1";
process.env.LIFTLAB_ALLOW_PRIVATE_FETCH ||= "1"; // let Claude snapshot the local demo pages

// Imported after the environment is set so the settings pick it up.
const { connect } = await import("./src/db.js");
const { seed } = await import("./scripts/seed-demo.js");
const { start } = await import("./src/server.js");

await connect();
const key = await seed();
await start({ port, host: args.host, quiet: true });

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
  │  Each new browser (or private window) is a new visitor.  Ctrl+C to stop.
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
  open(`${pub}/demo/?ll_debug=1`);
  open(`${pub}/`);
}
