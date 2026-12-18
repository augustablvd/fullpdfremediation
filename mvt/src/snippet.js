/** Builds the per-site JavaScript bundle served to visitors. */
import fs from "node:fs";
import path from "node:path";
import { PUBLIC_DIR, settings } from "./config.js";
import { db, fromRow } from "./db.js";
import { banditReweight } from "./analysis.js";
import { hydrate, siteSettings } from "./models.js";
import { hmacHex, safeEqual } from "./security.js";
import { targetSelector } from "./targeting.js";

export const RUNTIME_PATH = path.join(PUBLIC_DIR, "snippet", "runtime.js");
export const PICKER_PATH = path.join(PUBLIC_DIR, "snippet", "picker.js");
const CONFIG_TTL_MS = 10000; // in-process caching per site
const runtimeCache = { mtime: 0, src: "" };
const configCache = new Map();

export function runtimeSource() {
  const mtime = fs.statSync(RUNTIME_PATH).mtimeMs;
  if (runtimeCache.mtime !== mtime) Object.assign(runtimeCache, { mtime, src: fs.readFileSync(RUNTIME_PATH, "utf8") });
  return runtimeCache.src;
}

export function invalidate(siteKey) {
  if (siteKey) configCache.delete(siteKey);
  else configCache.clear();
}

function audience(a = {}) {
  const keymap = { min_width: "minWidth", max_width: "maxWidth", referrer_contains: "referrerContains", custom_js: "customJs" };
  const out = {};
  for (const [k, v] of Object.entries(a)) {
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue;
    out[keymap[k] || k] = v;
  }
  return out;
}

function expPayload(exp, targetAttribute) {
  // A variation with no target of its own (usually control) uses the experiment's first target,
  // so every arm is counted under the same condition: the section is on the page.
  const selectors = exp.variations.map((v) => targetSelector(v.target, targetAttribute));
  const fallback = selectors.find(Boolean) || "";
  return {
    id: exp.id, key: `exp${exp.id}`, name: exp.name, type: exp.type, activation: exp.activation,
    urlRules: exp.url_rules || [], audience: audience(exp.audience || {}), traffic: exp.traffic_percent,
    group: exp.exclusion_group || "", globalCss: exp.global_css || "", globalJs: exp.global_js || "",
    variations: exp.variations.map((v, i) => ({
      id: v.id, key: v.key, name: v.name, control: !!v.is_control, weight: v.weight, target: selectors[i] || fallback, html: (selectors[i] || fallback) ? v.html || "" : "", css: v.css || "",
      js: v.js || "", code: v.code || "", redirect: v.redirect_url || "", changes: v.changes || [],
    })),
    goals: exp.goals.map((g) => ({
      id: g.id, name: g.name, type: g.type, selector: g.selector || "", urlRules: g.url_rules || [],
      eventName: g.event_name || "", threshold: g.threshold || 0,
    })),
  };
}

export async function buildConfig(site) {
  const cached = configCache.get(site.site_key);
  if (cached && Date.now() - cached.at < CONFIG_TTL_MS) return cached.cfg;
  const experiments = [];
  if (site.active) {
    const rows = await db("experiments").where({ site_id: site.id, status: "running" }).orderBy("id");
    const staleBefore = new Date(Date.now() - settings.banditIntervalSeconds * 1000).toISOString();
    for (const row of rows) {
      const exp = await hydrate(fromRow("experiments", row));
      if (exp.allocation === "bandit" && (!exp.bandit_updated_at || exp.bandit_updated_at < staleBefore)) {
        await banditReweight(exp);
      }
      // Only ship approved variations; unapproved AI drafts never reach visitors.
      if (exp.variations.every((v) => v.approved)) experiments.push(expPayload(exp, siteSettings(site).targetAttribute));
    }
  }
  const groups = {};
  for (const e of experiments) if (e.group) (groups[e.group] ||= []).push(e.id);
  const cfg = {
    siteKey: site.site_key, endpoint: settings.publicUrl, domains: site.domains || [],
    settings: siteSettings(site), experiments, groups,
  };
  configCache.set(site.site_key, { at: Date.now(), cfg });
  return cfg;
}

export function renderBundle(cfg) {
  const blob = JSON.stringify(cfg).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return runtimeSource().replace("/*__LIFTLAB_CONFIG__*/ null", () => blob);
}

// ------------------------------------------------------------- preview links --
export function makePreviewToken(expId, variationKey, ttlHours = 72) {
  const payload = `${expId}.${variationKey}.${Math.floor(Date.now() / 1000) + ttlHours * 3600}`;
  return `${payload}.${hmacHex(payload).slice(0, 24)}`;
}

export function readPreviewToken(token) {
  const parts = String(token).split(".");
  if (parts.length !== 4) return null;
  const [expId, varKey, expTs, sig] = parts;
  const good = hmacHex(`${expId}.${varKey}.${expTs}`).slice(0, 24);
  if (!safeEqual(sig, good) || !(Number(expTs) >= Date.now() / 1000)) return null;
  const id = Number(expId);
  return Number.isInteger(id) ? [id, varKey] : null;
}

export async function buildPreviewConfig(site, token) {
  const parsed = readPreviewToken(token);
  if (!parsed) return null;
  const row = fromRow("experiments", await db("experiments").where({ id: parsed[0] }).first());
  if (!row || row.site_id !== site.id) return null;
  const exp = await hydrate(row);
  const variation = exp.variations.find((v) => v.key === parsed[1]);
  if (!variation) return null;
  const base = { ...(await buildConfig(site)) };
  const others = base.experiments.filter((e) => e.id !== exp.id);
  const previewExp = { ...expPayload(exp, siteSettings(site).targetAttribute), urlRules: [], audience: {}, traffic: 100 }; // preview anywhere
  return { ...base, experiments: [previewExp, ...others], preview: { experimentId: exp.id, variationKey: variation.key } };
}
