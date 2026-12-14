import crypto from "node:crypto";
import { Router } from "express";
import { settings } from "../config.js";
import { db, fromRow, insert, now, num, update } from "../db.js";
import { arr, bad, has, intParam, notFound, obj, reqStr, str } from "../http.js";
import { loadSite, siteDict } from "../models.js";
import { audit, auth, requireRole } from "../security.js";
import { invalidate } from "../snippet.js";
import { ingest } from "./public.js";

const router = Router();
const newSiteKey = () => crypto.randomBytes(8).toString("hex");

export function cleanDomains(domains) {
  const out = [];
  for (let d of domains || []) {
    d = String(d).trim().toLowerCase();
    if (!d) continue;
    if (d.includes("://")) {
      try {
        d = new URL(d).hostname;
      } catch {
        d = "";
      }
    }
    d = d.split("/")[0].split(":")[0];
    if (d.startsWith("www.")) d = d.slice(4);
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}

router.get("/sites", auth, async (_req, res) => {
  const counts = new Map((await db("experiments").select("site_id").count({ n: "*" })
    .where({ status: "running" }).groupBy("site_id")).map((r) => [r.site_id, num(r.n)]));
  const sites = (await db("sites").orderBy("id")).map((r) => fromRow("sites", r));
  res.json(sites.map((s) => siteDict(s, { running_experiments: counts.get(s.id) || 0 })));
});

router.post("/sites", requireRole("editor"), async (req, res) => {
  const name = reqStr(req.body, "name").trim() || "Untitled site";
  const id = await insert("sites", {
    name, site_key: newSiteKey(), domains: cleanDomains(arr(req.body, "domains")),
    settings: obj(req.body, "settings"), active: false, created_at: now(),
  });
  await audit(req.user, "site.create", "site", id, { name });
  res.json(siteDict(await loadSite(id)));
});

router.get("/sites/:id", auth, async (req, res) => res.json(siteDict(await loadSite(intParam(req.params.id)))));

router.patch("/sites/:id", requireRole("editor"), async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  const patch = {};
  if (has(req.body, "name") && req.body.name !== null) patch.name = str(req.body, "name");
  if (has(req.body, "domains") && req.body.domains !== null) patch.domains = cleanDomains(arr(req.body, "domains"));
  if (has(req.body, "settings") && req.body.settings !== null) {
    patch.settings = { ...(site.settings || {}), ...obj(req.body, "settings") };
    if ("linkedDomains" in patch.settings) patch.settings.linkedDomains = cleanDomains(arr(patch.settings, "linkedDomains"));
  }
  await update("sites", site.id, patch);
  await audit(req.user, "site.update", "site", site.id);
  invalidate(site.site_key);
  res.json(siteDict(await loadSite(site.id)));
});

/**
 * Server-to-server events, for funnel steps the snippet can't see: a CRM stage change,
 * a signed contract, an offline sale. Identify the visitor by the ID the snippet put in
 * the form's hidden "liftlab_vid" field (or liftlab.visitorId()).
 *   POST /api/sites/:id/events  { visitor_id, name, value?, url? }   or   { events: [ ... ] }
 * Matching custom/revenue goals of running experiments the visitor is in are converted.
 */
router.post("/sites/:id/events", requireRole("editor"), async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  const list = Array.isArray(req.body?.events) ? req.body.events : [req.body || {}];
  if (!list.length || list.length > 100) throw bad("Send between 1 and 100 events");
  const results = [];
  for (const item of list) {
    const vid = String(item?.visitor_id ?? "").trim();
    const name = String(item?.name ?? "").trim().slice(0, 255);
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(vid)) throw bad("visitor_id is missing or invalid");
    if (!name) throw bad("name is required");
    const value = item.value === undefined || item.value === null || item.value === "" ? null : Number(item.value);
    if (value !== null && !Number.isFinite(value)) throw bad("value must be a number");
    const assigned = await db("assignments as a").join("experiments as e", "e.id", "a.experiment_id")
      .where({ "e.site_id": site.id, "a.visitor_id": vid }).select("a.experiment_id", "a.variation_id", "e.status");
    const exps = Object.fromEntries(assigned.map((a) => [String(a.experiment_id), a.variation_id]));
    const events = [{ type: "custom", name, value, url: String(item.url ?? ""), exps, props: { source: "server" } }];
    const running = assigned.filter((a) => a.status === "running").map((a) => a.experiment_id);
    const goals = (running.length ? await db("goals").whereIn("experiment_id", running) : []).filter((g) =>
      (g.type === "custom" && g.event_name === name) ||
      (g.type === "revenue" && value !== null && (!g.event_name || g.event_name === name)));
    for (const g of goals) {
      events.push({ type: "goal", e: g.experiment_id, g: g.id, value: g.type === "revenue" ? value : null, url: String(item.url ?? "") });
    }
    const counts = await ingest(site, { vid, sid: "server", isNew: false, device: "", browser: "", events });
    results.push({ visitor_id: vid, name, experiments: Object.keys(exps).length, conversions: counts.conversions });
  }
  res.json({ ok: true, results });
});

router.delete("/sites/:id", requireRole("admin"), async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  await db("sites").where({ id: site.id }).del();
  await audit(req.user, "site.delete", "site", site.id);
  invalidate(site.site_key);
  res.json({ ok: true });
});

/** The activation button: one click turns experimentation on/off for the whole site. */
router.post("/sites/:id/activate", requireRole("editor"), async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  if (typeof req.body?.active !== "boolean") throw bad("active must be true or false");
  await update("sites", site.id, { active: req.body.active });
  await audit(req.user, req.body.active ? "site.activate" : "site.deactivate", "site", site.id);
  invalidate(site.site_key);
  res.json(siteDict(await loadSite(site.id)));
});

router.post("/sites/:id/rotate-key", requireRole("admin"), async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  await update("sites", site.id, { site_key: newSiteKey() });
  await audit(req.user, "site.rotate_key", "site", site.id);
  invalidate(site.site_key);
  res.json(siteDict(await loadSite(site.id)));
});

router.get("/sites/:id/install", auth, async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  const pub = settings.publicUrl;
  const src = `${pub}/s/${site.site_key}.js`;
  res.json({
    snippet: `<!-- LiftLab: place as high in <head> as possible, before analytics tags -->\n` +
      `<link rel="preconnect" href="${pub}">\n<script src="${src}"></script>`,
    gtm: `<script>\n(function(){var s=document.createElement('script');s.src='${src}';document.head.appendChild(s);})();\n</script>`,
    gtm_note: "Loading through Google Tag Manager is asynchronous, so visual tests may flicker. " +
      "Use the <head> snippet for anything above the fold.",
    track_example: "<script>\n  window.liftlab = window.liftlab || [];\n" +
      "  // custom goal\n  liftlab.push(['track', 'signup_completed']);\n" +
      "  // revenue goal (e.g. on the order confirmation page)\n  liftlab.push(['revenue', 129.99, 'purchase']);\n" +
      "  // consent (only if 'require consent' is enabled)\n  liftlab.push(['consent', true]);\n</script>",
    qa: {
      debug: "Append ?ll_debug=1 to any page URL to log decisions in the console and show the debug badge.",
      force: "Append ?ll_force=<experimentId>:<variationKey> to force a variation (not recorded as a new assignment).",
      optout: "Append ?ll_optout=1 to permanently exclude your own browser.",
    },
  });
});

/** Installation check: has the snippet reported anything recently? */
router.get("/sites/:id/verify", auth, async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  const last = await db("events").where({ site_id: site.id }).orderBy("id", "desc").first();
  res.json({ installed: !!last, last_event_at: last ? last.ts : null, last_url: last ? last.url : null, active: site.active });
});

// -------------------------------------------------------------- element picker --
router.post("/sites/:id/picker", requireRole("editor"), async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  const url = reqStr(req.body, "url");
  let protocol = "";
  try {
    protocol = new URL(url).protocol;
  } catch { /* handled below */ }
  if (!["http:", "https:"].includes(protocol)) throw bad("Enter a full http(s) URL of a page where the snippet is installed");
  const token = crypto.randomBytes(16).toString("base64url");
  await db("picker_sessions").insert({ token, site_id: site.id, selections: "[]", created_at: now() });
  res.json({ token, open_url: url.split("#")[0] + "#ll_pick=" + token });
});

router.get("/picker/:token", auth, async (req, res) => {
  const ps = fromRow("picker_sessions", await db("picker_sessions").where({ token: req.params.token }).first());
  if (!ps) throw notFound("Picker session not found");
  res.json({ token: ps.token, selections: ps.selections || [] });
});

export default router;
