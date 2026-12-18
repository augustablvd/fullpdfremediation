import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { PUBLIC_DIR, ROOT_DIR, settings, VERSION } from "./config.js";
import { db, insert, now } from "./db.js";
import { HttpError } from "./http.js";
import { hashPassword } from "./security.js";
import aiRoutes from "./routes/ai.js";
import authRoutes from "./routes/auth.js";
import experimentRoutes from "./routes/experiments.js";
import publicRoutes from "./routes/public.js";
import resultRoutes from "./routes/results.js";
import siteRoutes from "./routes/sites.js";

/** Create the first admin account on an empty database. */
export async function initAdmin() {
  if (await db("users").first()) return;
  let password = settings.adminPassword;
  if (!password) {
    password = crypto.randomBytes(12).toString("base64url");
    console.warn(`[liftlab] Created admin ${settings.adminEmail} with generated password: ${password}  ` +
      "(set LIFTLAB_ADMIN_PASSWORD to choose one)");
  }
  await insert("users", {
    email: settings.adminEmail.toLowerCase(), name: "Admin", role: "admin", password_hash: hashPassword(password),
    created_at: now(),
  });
}

const API_ROUTERS = [
  ["Auth, users & API keys", authRoutes], ["Sites", siteRoutes], ["Experiments, variations & goals", experimentRoutes],
  ["Results, calculators & export", resultRoutes], ["Claude (design-to-code, case studies)", aiRoutes],
];

function routeList(router) {
  const out = [];
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const methods = Object.keys(layer.route.methods).filter((m) => m !== "_all").map((m) => m.toUpperCase());
    const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
    for (const p of paths) out.push({ methods, path: "/api" + p });
  }
  return out;
}

function docsPage() {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const sections = API_ROUTERS.map(([title, r]) => `<h2>${esc(title)}</h2><table>${routeList(r)
    .map((x) => `<tr><td><code>${x.methods.join(", ")}</code></td><td><code>${esc(x.path)}</code></td></tr>`).join("")}</table>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LiftLab API</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:900px;margin:0 auto;padding:16px;color:#111;background:#fff}
table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #e5e7eb;padding:6px 8px;vertical-align:top}td:first-child{width:150px}
code{font-size:13px;word-break:break-all}@media(prefers-color-scheme:dark){body{background:#0f1115;color:#e5e7eb}td{border-color:#2a2f3a}}</style></head>
<body><h1>LiftLab REST API <small>v${VERSION}</small></h1>
<p>Authenticate with <code>Authorization: Bearer ll_…</code> (create keys under Admin → API keys). Request and response
bodies are JSON. Errors return <code>{"detail": "…"}</code> with a 4xx/5xx status. Dashboard sessions (cookies) must also
send <code>X-LiftLab: 1</code> on writes.</p>
<p>Exports accept <code>?format=csv|json|ndjson</code>. <code>GET /api/export/events</code> takes
<code>site_id</code>, <code>experiment_id</code>, <code>type</code> (comma-separated), <code>from</code>, <code>to</code> (ISO dates).</p>
${sections}
<h2>Public (visitors' browsers)</h2><table>
<tr><td><code>GET</code></td><td><code>/s/{siteKey}.js</code> — the snippet with the site's live config</td></tr>
<tr><td><code>POST</code></td><td><code>/t/{siteKey}</code> — event ingestion (text/plain JSON batch)</td></tr>
<tr><td><code>GET</code></td><td><code>/healthz</code></td></tr></table></body></html>`;
}

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);

  app.use((req, res, next) => {
    if (req.path === "/" || req.path.startsWith("/app") || req.path.startsWith("/api")) {
      res.set({ "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" });
    }
    next();
  });

  app.use(publicRoutes);
  app.get("/healthz", (_req, res) => res.json({ ok: true, version: VERSION }));
  app.get("/api/docs", (_req, res) => res.type("html").send(docsPage()));

  const api = express.Router();
  api.use(express.json({ limit: "2mb" }));
  for (const [, r] of API_ROUTERS) api.use(r);
  api.use((_req, _res, next) => next(new HttpError(404, "Not found")));
  app.use("/api", api);

  // Browsers must always check for a newer dashboard or demo file, so a deploy takes effect on
  // the next page load (without this they may keep running a stale app.js for hours).
  const revalidate = { setHeaders: (res) => res.set("Cache-Control", "no-cache") };
  app.use("/app/static", express.static(path.join(PUBLIC_DIR, "app"), { index: false, ...revalidate }));
  const demoDir = path.join(ROOT_DIR, "demo");
  if (settings.serveDemo && fs.existsSync(demoDir)) {
    // A fake "client website" for demos, served from the same origin.
    app.use("/demo", express.static(demoDir, revalidate));
  }
  // index.html links its assets with a content hash (?v=…), so each deploy loads fresh files.
  const appDir = path.join(PUBLIC_DIR, "app");
  const assetVersion = (file) => crypto.createHash("sha1").update(fs.readFileSync(path.join(appDir, file))).digest("hex").slice(0, 10);
  const indexHtml = fs.readFileSync(path.join(appDir, "index.html"), "utf8")
    .replace(/\/app\/static\/(app\.(?:js|css))"/g, (_m, file) => `/app/static/${file}?v=${assetVersion(file)}"`);
  const dashboard = (_req, res) => res.set("Cache-Control", "no-cache").type("html").send(indexHtml);
  app.get(["/", "/app", "/app/{*rest}"], dashboard);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    let status = err instanceof HttpError ? err.status : err.status || err.statusCode || 500;
    if (status < 400 || status > 599) status = 500;
    if (status >= 500 && !(err instanceof HttpError)) console.error("[liftlab]", req.method, req.path, err);
    const detail = status >= 500 && !(err instanceof HttpError) ? "Internal server error"
      : err.type === "entity.too.large" ? "Payload too large"
        : err.type === "entity.parse.failed" ? "Invalid JSON" : err.detail || err.message;
    if (req.path.startsWith("/t/") || req.path.startsWith("/p/")) res.set("Access-Control-Allow-Origin", "*");
    if (!res.headersSent) res.status(status).json({ detail });
    else res.end();
  });
  return app;
}
