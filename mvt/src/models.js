/** Loaders and API serialisers for the core entities. */
import { db, fromRow } from "./db.js";
import { notFound } from "./http.js";
import { DEFAULT_TARGET_ATTRIBUTE } from "./targeting.js";

export const DEFAULT_SITE_SETTINGS = {
  antiFlicker: true,
  antiFlickerMs: 2000,
  clickTracking: true,
  respectDnt: false,
  requireConsent: false,
  cookieDomain: "",
  // Other domains in the funnel (they run the same snippet). Links to them carry the visitor along.
  linkedDomains: [],
  // Attribute used when a variation's "Target section" is a bare value (e.g. data-compid="…").
  targetAttribute: DEFAULT_TARGET_ATTRIBUTE,
  analytics: {
    dataLayer: true, ga4: true, segment: true, mixpanel: true, heap: true, clarity: true, hotjar: true,
    eventName: "liftlab_exposure",
  },
};

export function siteSettings(site) {
  const merged = structuredClone(DEFAULT_SITE_SETTINGS);
  for (const [k, v] of Object.entries(site.settings || {})) {
    if (k === "analytics" && v && typeof v === "object" && !Array.isArray(v)) Object.assign(merged.analytics, v);
    else merged[k] = v;
  }
  return merged;
}

export async function loadSite(id, trx = db) {
  const site = fromRow("sites", await trx("sites").where({ id }).first());
  if (!site) throw notFound("Site not found");
  return site;
}

export async function siteByKey(siteKey, trx = db) {
  return fromRow("sites", await trx("sites").where({ site_key: siteKey }).first());
}

/** Experiment with its variations and goals (ordered by id) attached. */
export async function hydrate(exp, trx = db) {
  exp.variations = (await trx("variations").where({ experiment_id: exp.id }).orderBy("id"))
    .map((r) => fromRow("variations", r));
  exp.goals = (await trx("goals").where({ experiment_id: exp.id }).orderBy("id")).map((r) => fromRow("goals", r));
  return exp;
}

export async function loadExperiment(id, trx = db) {
  const exp = fromRow("experiments", await trx("experiments").where({ id }).first());
  if (!exp) throw notFound("Experiment not found");
  return hydrate(exp, trx);
}

export async function loadVariation(id, trx = db) {
  const v = fromRow("variations", await trx("variations").where({ id }).first());
  if (!v) throw notFound("Variation not found");
  return v;
}

export async function loadGoal(id, trx = db) {
  const g = fromRow("goals", await trx("goals").where({ id }).first());
  if (!g) throw notFound("Goal not found");
  return g;
}

// ------------------------------------------------------------ serialisers --
export function siteDict(s, extra = {}) {
  return {
    id: s.id, name: s.name, site_key: s.site_key, domains: s.domains || [], active: !!s.active,
    settings: siteSettings(s), created_at: s.created_at, ...extra,
  };
}

export function variationDict(v) {
  return {
    id: v.id, experiment_id: v.experiment_id, key: v.key, name: v.name, description: v.description || "",
    is_control: !!v.is_control, weight: v.weight, css: v.css || "", js: v.js || "", redirect_url: v.redirect_url || "",
    target: v.target || "", html: v.html || "", code: v.code || "", changes: v.changes || [], factor_levels: v.factor_levels || [], ai_generated: !!v.ai_generated,
    approved: !!v.approved,
  };
}

export function goalDict(g) {
  return {
    id: g.id, experiment_id: g.experiment_id, name: g.name, type: g.type, selector: g.selector || "",
    url_rules: g.url_rules || [], event_name: g.event_name || "", threshold: g.threshold || 0,
    is_primary: !!g.is_primary,
  };
}

export function experimentDict(e, full = true) {
  const d = {
    id: e.id, site_id: e.site_id, name: e.name, type: e.type, allocation: e.allocation, status: e.status,
    hypothesis: e.hypothesis || "", description: e.description || "", traffic_percent: e.traffic_percent,
    started_at: e.started_at, ended_at: e.ended_at, created_at: e.created_at, updated_at: e.updated_at,
    winner_variation_id: e.winner_variation_id, primary_goal_id: e.primary_goal_id,
    variation_count: (e.variations || []).length, goal_count: (e.goals || []).length,
  };
  if (full) {
    Object.assign(d, {
      url_rules: e.url_rules || [], audience: e.audience || {}, exclusion_group: e.exclusion_group || "",
      factors: e.factors || [], settings: e.settings || {}, activation: e.activation,
      global_css: e.global_css || "", global_js: e.global_js || "",
      variations: (e.variations || []).map(variationDict), goals: (e.goals || []).map(goalDict),
    });
  }
  return d;
}
