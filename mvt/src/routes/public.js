/** Endpoints hit by visitors' browsers on client sites (no auth, CORS-open). */
import fs from "node:fs";
import express, { Router } from "express";
import { settings } from "../config.js";
import { db, fromRow, insertIgnore, now, toRow, upsertIncrement } from "../db.js";
import { HttpError } from "../http.js";
import { hydrate, siteByKey } from "../models.js";
import { buildConfig, buildPreviewConfig, PICKER_PATH, renderBundle } from "../snippet.js";

const router = Router();

const CORS = {
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400",
};
const BOT_RE = /bot|crawl|spider|slurp|bingpreview|headless|lighthouse|pingdom|gtmetrix|phantom|selenium|puppeteer|playwright|facebookexternalhit|embedly|whatsapp|preview/i;
const COUNTRY_HEADERS = ["cf-ipcountry", "cloudfront-viewer-country", "x-vercel-ip-country", "x-country-code",
  "x-appengine-country", "fastly-geo-country"];
const MAX_BODY = 64 * 1024;
const VID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DIGITS = /^\d+$/;

/** Per-IP sliding window — protects the ingestion endpoint from floods. */
export class RateLimiter {
  constructor(limit, windowMs) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  allow(key) {
    const t = Date.now();
    let q = this.hits.get(key);
    if (!q) {
      if (this.hits.size > 50000) this.hits.clear();
      q = [];
      this.hits.set(key, q);
    }
    while (q.length && t - q[0] > this.windowMs) q.shift();
    if (q.length >= this.limit) return false;
    q.push(t);
    return true;
  }
}

let limiter = null;
const getLimiter = () => (limiter ||= new RateLimiter(settings.rateLimitPerMinute, 60000));
export const resetLimiter = () => { limiter = null; };

const clientIp = (req) => (req.get("x-forwarded-for") || "").split(",")[0].trim() || req.socket.remoteAddress || "";

function country(req) {
  for (const h of COUNTRY_HEADERS) {
    const v = req.get(h);
    if (v && v.length <= 3) return v.toUpperCase();
  }
  return "";
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function hostAllowed(site, req) {
  if (!site.domains?.length) return true;
  const host = hostOf(req.get("origin") || req.get("referer") || "");
  if (!host) return true; // sendBeacon from some browsers omits Origin; data is still bot/rate filtered
  const linked = Array.isArray(site.settings?.linkedDomains) ? site.settings.linkedDomains : [];
  return [...site.domains, ...linked].some((d) => host === d || host.endsWith("." + d));
}

const cors = (res) => res.set(CORS);
const rawBody = express.raw({ type: () => true, limit: MAX_BODY });

router.options(["/t/:siteKey", "/p/:token"], (_req, res) => cors(res).status(204).end());

router.get("/s/picker.js", (_req, res) => {
  cors(res).set({ "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" })
    .send(fs.readFileSync(PICKER_PATH, "utf8"));
});

router.get("/s/:file", async (req, res, next) => {
  const m = /^(.+)\.js$/.exec(req.params.file);
  if (!m) return next();
  res.type("application/javascript");
  const site = await siteByKey(m[1]);
  if (!site) return res.status(404).send("/* LiftLab: unknown site key */");
  let cfg;
  let cache;
  if (req.query.preview) {
    cfg = await buildPreviewConfig(site, String(req.query.preview));
    if (!cfg) {
      return res.set("Cache-Control", "no-store").send("console.warn('[LiftLab] preview link expired or invalid');");
    }
    cache = "no-store";
  } else {
    cfg = await buildConfig(site);
    cache = `private, max-age=${settings.snippetCacheSeconds}`;
  }
  const c = country(req);
  if (c) cfg = { ...cfg, country: c };
  cors(res).set({ "Cache-Control": cache, "X-Content-Type-Options": "nosniff" }).send(renderBundle(cfg));
});

router.post("/t/:siteKey", rawBody, async (req, res) => {
  cors(res);
  if (!getLimiter().allow(clientIp(req))) return res.status(429).type("text/plain").send("rate limited");
  if (BOT_RE.test(req.get("user-agent") || "")) return res.status(204).end();
  let payload;
  try {
    const text = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    payload = JSON.parse(text || "{}");
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new HttpError(400, "Invalid JSON");
  const site = await siteByKey(req.params.siteKey);
  if (!site || !site.active || !hostAllowed(site, req)) return res.status(204).end();
  if (!VID_RE.test(String(payload.vid ?? ""))) throw new HttpError(400, "Invalid visitor id");
  await ingest(site, payload, { country: country(req), qa: !!payload.qa });
  res.status(204).end();
});

function num(v) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const f = Number(v);
  return Number.isFinite(f) && Math.abs(f) < 1e12 ? f : null;
}

/** Email addresses in query strings (e.g. from GET forms) never reach the database. */
const EMAIL_RE = /[^\s/?&=]+(@|%40)[^\s/?&=]+\.[a-z]{2,}/gi;
export function redactUrl(url) {
  return String(url ?? "").replace(EMAIL_RE, "[redacted]");
}

const refHost = (ref) => (ref ? hostOf(ref).slice(0, 128) : "");

/** Validate and store a batch from the snippet. Returns counts (useful for tests). */
export async function ingest(site, payload, { country: ctry = "", qa = false } = {}) {
  const vid = String(payload.vid);
  const sid = String(payload.sid ?? "").slice(0, 64);
  const device = String(payload.device ?? "").slice(0, 16);
  const browser = String(payload.browser ?? "").slice(0, 32);
  const referrer = redactUrl(payload.ref).slice(0, 1000);
  const isNew = payload.isNew === undefined ? true : !!payload.isNew;
  const events = payload.events;
  if (!Array.isArray(events)) return { stored: 0 };
  const counts = { stored: 0, assignments: 0, conversions: 0 };

  await db.transaction(async (trx) => {
    const expIds = [...new Set(events.filter((e) => e && DIGITS.test(String(e.e ?? ""))).map((e) => Number(e.e)))];
    const exps = new Map();
    if (expIds.length) {
      const rows = await trx("experiments").whereIn("id", expIds).where({ site_id: site.id });
      for (const r of rows) exps.set(r.id, await hydrate(fromRow("experiments", r), trx));
    }
    const assigned = new Map();
    const assignmentFor = async (expId) => {
      if (!assigned.has(expId)) {
        const a = await trx("assignments").select("variation_id").where({ experiment_id: expId, visitor_id: vid }).first();
        assigned.set(expId, a ? a.variation_id : null);
      }
      return assigned.get(expId);
    };

    const ts = now();
    const toStore = [];
    for (const ev of events.slice(0, 50)) {
      if (!ev || typeof ev !== "object") continue;
      const etype = ev.type;
      const exp = DIGITS.test(String(ev.e ?? "")) ? exps.get(Number(ev.e)) : undefined;
      const row = {
        site_id: site.id, ts, type: String(etype).slice(0, 24), visitor_id: vid, session_id: sid,
        url: redactUrl(ev.url).slice(0, 2000), device, browser, country: ctry, referrer, props: {},
      };
      if (qa) row.props.qa = true;

      if (etype === "exposure") {
        if (!exp) continue;
        const varId = DIGITS.test(String(ev.v ?? "")) ? Number(ev.v) : 0;
        if (!exp.variations.some((v) => v.id === varId)) continue;
        Object.assign(row, { experiment_id: exp.id, variation_id: varId });
        if (exp.status === "running" && !qa) {
          const inserted = await insertIgnore("assignments", {
            experiment_id: exp.id, variation_id: varId, visitor_id: vid, first_seen: ts, device, browser,
            country: ctry, source: refHost(referrer), is_new: isNew,
          }, ["experiment_id", "visitor_id"], trx);
          if (inserted) {
            assigned.set(exp.id, varId);
            counts.assignments++;
          }
        }
      } else if (etype === "goal") {
        if (!exp) continue;
        const goalId = DIGITS.test(String(ev.g ?? "")) ? Number(ev.g) : 0;
        const goal = exp.goals.find((g) => g.id === goalId);
        if (!goal) continue;
        const value = num(ev.value);
        Object.assign(row, { experiment_id: exp.id, goal_id: goal.id, value, selector: String(ev.sel ?? "").slice(0, 500) });
        // Attribution uses the server-side assignment, never the client's claim,
        // and only counts visitors who were exposed before converting.
        const varId = await assignmentFor(exp.id);
        row.variation_id = varId;
        if (varId && exp.status === "running" && !qa) {
          await upsertIncrement("conversions", {
            experiment_id: exp.id, variation_id: varId, goal_id: goal.id, visitor_id: vid, first_at: ts, count: 1,
            revenue: value || 0,
          }, ["experiment_id", "goal_id", "visitor_id"], ["count", "revenue"], trx);
          counts.conversions++;
        }
      } else if (["click", "pageview", "custom", "exit"].includes(etype)) {
        const exm = ev.exps && typeof ev.exps === "object" && !Array.isArray(ev.exps) ? ev.exps : {};
        row.props.exps = Object.fromEntries(Object.entries(exm).slice(0, 50).map(([k, v]) => [String(k), v]));
        if (etype === "click") {
          Object.assign(row, {
            selector: String(ev.sel ?? "").slice(0, 500), element_text: String(ev.text ?? "").slice(0, 255),
            x: num(ev.x), y: num(ev.y),
          });
        } else if (etype === "exit") {
          // Off-site destination: keep scheme, host and path only (no query strings).
          let dest = "";
          try {
            const u = new URL(String(ev.dest ?? ""));
            if (["http:", "https:"].includes(u.protocol)) dest = `${u.protocol}//${u.host}${u.pathname}`;
          } catch { /* invalid URL */ }
          if (!dest) continue;
          Object.assign(row, { selector: dest.slice(0, 500), element_text: String(ev.text ?? "").slice(0, 255) });
        } else if (etype === "custom") {
          Object.assign(row, { selector: String(ev.name ?? "").slice(0, 500), value: num(ev.value) });
          if (ev.props && typeof ev.props === "object" && !Array.isArray(ev.props)) {
            row.props.data = Object.fromEntries(Object.entries(ev.props).slice(0, 30)
              .filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))
              .map(([k, v]) => [String(k).slice(0, 64), v]));
          }
        } else {
          row.props.title = String(ev.title ?? "").slice(0, 255);
        }
      } else {
        continue;
      }
      toStore.push(toRow("events", row));
    }
    if (toStore.length) await trx("events").insert(toStore);
    counts.stored = toStore.length;
  });
  return counts;
}

router.post("/p/:token", express.raw({ type: () => true, limit: 8192 }), async (req, res) => {
  cors(res);
  const ps = fromRow("picker_sessions", await db("picker_sessions").where({ token: req.params.token }).first());
  if (!ps || Date.now() - Date.parse(ps.created_at) > 3 * 3600 * 1000) return res.status(404).end();
  let item;
  try {
    item = JSON.parse((Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "") || "{}");
  } catch {
    return res.status(400).end();
  }
  const sel = {
    selector: String(item?.selector ?? "").slice(0, 500), text: String(item?.text ?? "").slice(0, 120),
    tag: String(item?.tag ?? "").slice(0, 20), url: String(item?.url ?? "").slice(0, 1000),
  };
  if (sel.selector && (ps.selections || []).length < 100) {
    await db("picker_sessions").where({ token: ps.token }).update({ selections: JSON.stringify([...(ps.selections || []), sel]) });
  }
  res.status(204).end();
});

export default router;
