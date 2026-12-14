import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PUBLIC_DIR = path.join(ROOT_DIR, "public");
export const VERSION = "1.0.0";

function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

/** Settings are read on demand so tests and the demo runner can set env vars before first use. */
export function loadSettings() {
  return {
    // Where the dashboard/API/snippet are served from, e.g. https://tests.example.com
    publicUrl: env("LIFTLAB_PUBLIC_URL", "http://localhost:8000").replace(/\/+$/, ""),
    // sqlite file path (or sqlite:///path) or a postgres:// URL
    databaseUrl: env("LIFTLAB_DATABASE_URL", path.join(ROOT_DIR, "liftlab.db")),
    // Signs dashboard sessions and preview links. MUST be set in production so sessions survive restarts.
    secretKey: env("LIFTLAB_SECRET_KEY", null) || crypto.randomBytes(32).toString("hex"),
    // Initial admin account, created on first boot if no users exist.
    adminEmail: env("LIFTLAB_ADMIN_EMAIL", "admin@localhost"),
    adminPassword: env("LIFTLAB_ADMIN_PASSWORD", null),
    // Claude API (design-to-code + case studies). The SDK reads ANTHROPIC_API_KEY.
    claudeModel: env("LIFTLAB_CLAUDE_MODEL", "claude-opus-5-5"),
    // Snippet browser cache (seconds) — how fast a pause/launch reaches visitors' browsers.
    snippetCacheSeconds: parseInt(env("LIFTLAB_SNIPPET_CACHE_SECONDS", "60"), 10),
    // Bandit re-allocation interval (seconds)
    banditIntervalSeconds: parseInt(env("LIFTLAB_BANDIT_INTERVAL_SECONDS", "3600"), 10),
    // Max upload size for design images (bytes)
    maxUploadBytes: parseInt(env("LIFTLAB_MAX_UPLOAD_BYTES", String(8 * 1024 * 1024)), 10),
    // Set to "1" behind HTTPS so cookies are Secure.
    secureCookies: env("LIFTLAB_SECURE_COOKIES", "0") === "1",
    // Max tracking requests per IP per minute (offices behind one NAT need headroom).
    rateLimitPerMinute: parseInt(env("LIFTLAB_RATE_LIMIT_PER_MIN", "600"), 10),
    // Serve the demo client site at /demo (run-demo.js turns this on).
    serveDemo: env("LIFTLAB_SERVE_DEMO", "0") === "1",
    // Allow page snapshots from private network addresses (dev only).
    allowPrivateFetch: env("LIFTLAB_ALLOW_PRIVATE_FETCH", "0") === "1",
    port: parseInt(env("PORT", env("LIFTLAB_PORT", "8000")), 10),
    host: env("LIFTLAB_HOST", "0.0.0.0"),
  };
}

export let settings = loadSettings();

/** Re-read the environment (used by tests and the demo runner). */
export function reloadSettings() {
  settings = loadSettings();
  return settings;
}
