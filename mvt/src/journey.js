/**
 * Post-exposure journeys: where visitors went after they qualified for an experiment.
 *
 * For every assigned visitor the report walks their events in order, starting at the
 * exposure: pages on any domain that runs the snippet (including other funnel domains
 * the visitor was handed off to), exits to other sites, custom events and goals.
 */
import * as stats from "./stats.js";
import { db } from "./db.js";
import { experimentSettings } from "./analysis.js";

export const DEFAULT_WINDOW_DAYS = 7;
export const FUNNEL_STEP_TYPES = ["url", "event", "goal", "exit"];
const MAX_ROWS = 500000;
const TOP = 12;

function parseUrl(raw) {
  try {
    const u = new URL(raw);
    return { host: u.hostname.toLowerCase().replace(/^www\./, ""), path: (u.pathname.replace(/\/+$/, "") || "/") };
  } catch {
    return { host: "", path: String(raw || "") };
  }
}
const pageKey = (raw) => { const u = parseUrl(raw); return `${u.host}${u.path}`; };

/** Validate funnel steps from the dashboard: [{name, type, value}]. */
export function cleanFunnel(steps) {
  if (!Array.isArray(steps)) return [];
  return steps.slice(0, 12).map((s) => ({
    name: String(s?.name ?? "").trim().slice(0, 80),
    type: FUNNEL_STEP_TYPES.includes(s?.type) ? s.type : "url",
    value: String(s?.value ?? "").trim().slice(0, 500),
  })).filter((s) => s.value).map((s) => ({ ...s, name: s.name || s.value }));
}

function stepMatches(step, ev) {
  const v = step.value.toLowerCase();
  if (step.type === "url") return ev.type === "pageview" && String(ev.url || "").toLowerCase().includes(v);
  if (step.type === "event") return ev.type === "custom" && String(ev.selector || "").toLowerCase() === v;
  if (step.type === "goal") return ev.type === "goal" && String(ev.goal_id) === step.value;
  if (step.type === "exit") return ev.type === "exit" && String(ev.selector || "").toLowerCase().includes(v);
  return false;
}

function isQa(props) {
  if (!props) return false;
  if (typeof props === "object") return !!props.qa;
  return props.includes('"qa":true');
}

export async function journeyReport(exp) {
  const cfg = experimentSettings(exp);
  const windowDays = Number(cfg.journey_window_days) > 0 ? Math.min(Number(cfg.journey_window_days), 90) : DEFAULT_WINDOW_DAYS;
  const funnel = cleanFunnel(cfg.funnel);
  const windowMs = windowDays * 86400000;

  let q = db("events as e")
    .join("assignments as a", (j) => j.on("a.visitor_id", "=", "e.visitor_id").andOn("a.experiment_id", "=", db.raw("?", [exp.id])))
    .where("e.site_id", exp.site_id)
    .whereIn("e.type", ["exposure", "pageview", "exit", "custom", "goal"])
    .where("e.ts", ">=", db.ref("a.first_seen"))
    .select("e.id", "e.visitor_id", "e.type", "e.url", "e.selector", "e.experiment_id", "e.goal_id", "e.props", "e.ts",
      "a.variation_id", "a.first_seen");
  if (exp.ended_at) q = q.where("e.ts", "<=", new Date(Date.parse(exp.ended_at) + windowMs).toISOString());
  const rows = await q.orderBy([{ column: "e.visitor_id" }, { column: "e.id" }]).limit(MAX_ROWS + 1);
  const truncated = rows.length > MAX_ROWS;
  if (truncated) rows.length = MAX_ROWS;

  // Visitors with no tracked events at all (e.g. assignments only) still count as exposed.
  const exposedRows = await db("assignments").select("variation_id").count({ n: "*" })
    .where({ experiment_id: exp.id }).groupBy("variation_id");
  const exposed = new Map(exposedRows.map((r) => [r.variation_id, Number(r.n)]));

  const per = new Map(exp.variations.map((v) => [v.id, {
    next: new Map(), paths: new Map(), exits: new Map(), hosts: new Map(), funnel: new Array(funnel.length).fill(0),
    continued: 0, exited: 0, pages: 0, seen: 0,
  }]));
  const exposureHosts = new Map();

  const finish = (visitor) => {
    const p = per.get(visitor.variation_id);
    if (!p) return;
    p.seen++;
    const steps = visitor.steps;
    const nextKey = steps.length ? steps[0].label : "(no further activity)";
    p.next.set(nextKey, (p.next.get(nextKey) || 0) + 1);
    const path = steps.slice(0, 3).map((s) => s.label);
    if (!steps.length) path.push("(no further activity)");
    else if (steps.length <= 3 && steps[steps.length - 1].kind !== "exit") path.push("(end)");
    const pathKey = path.join(" → ");
    p.paths.set(pathKey, (p.paths.get(pathKey) || 0) + 1);
    const pages = steps.filter((s) => s.kind === "page");
    if (steps.length && steps[0].kind === "page") p.continued++;
    if (steps.length && steps[0].kind === "exit") p.exited++;
    p.pages += pages.length;
    for (const host of new Set(pages.map((s) => s.host))) p.hosts.set(host, (p.hosts.get(host) || 0) + 1);
    for (const dest of new Set(steps.filter((s) => s.kind === "exit").map((s) => s.host))) {
      p.exits.set(dest, (p.exits.get(dest) || 0) + 1);
    }
    for (let k = 0; k < visitor.funnelReached; k++) p.funnel[k]++;
  };

  let cur = null;
  for (const r of rows) {
    if (!cur || cur.visitor_id !== r.visitor_id) {
      if (cur) finish(cur);
      cur = { visitor_id: r.visitor_id, variation_id: r.variation_id, anchored: false, current: null, steps: [],
        funnelReached: 0, limit: Date.parse(r.first_seen) + windowMs };
    }
    if (isQa(r.props)) continue;
    if (Date.parse(r.ts) > cur.limit) continue;
    if (!cur.anchored) {
      // The exposure is the starting line; skip anything logged before it in the same batch.
      if (r.type === "exposure" && r.experiment_id === exp.id) {
        cur.anchored = true;
        cur.current = pageKey(r.url);
        const h = parseUrl(r.url).host;
        exposureHosts.set(h, (exposureHosts.get(h) || 0) + 1);
      }
      continue;
    }
    if (funnel.length && cur.funnelReached < funnel.length && stepMatches(funnel[cur.funnelReached], r)) cur.funnelReached++;
    if (r.type === "pageview") {
      const key = pageKey(r.url);
      if (key === cur.current) continue; // reload / same page
      cur.current = key;
      const u = parseUrl(r.url);
      cur.steps.push({ kind: "page", label: key, host: u.host, path: u.path });
    } else if (r.type === "exit") {
      const u = parseUrl(r.selector);
      cur.steps.push({ kind: "exit", label: `↗ ${u.host}`, host: u.host, path: u.path });
    }
  }
  if (cur) finish(cur);

  // Show paths on the main (tested) domain without the host; other domains in full.
  const mainHost = [...exposureHosts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  const relabel = (m) => {
    const out = new Map();
    for (const [k, n] of m) {
      const label = k.split(" → ").map((part) => (mainHost && part.startsWith(mainHost + "/") ? part.slice(mainHost.length) : part)).join(" → ");
      out.set(label, (out.get(label) || 0) + n);
    }
    return out;
  };
  for (const p of per.values()) { p.next = relabel(p.next); p.paths = relabel(p.paths); }

  const control = exp.variations.find((v) => v.is_control) || exp.variations[0];
  const nOf = (vid) => exposed.get(vid) || 0;
  const table = (field) => {
    const totals = new Map();
    for (const p of per.values()) for (const [k, n] of p[field]) totals.set(k, (totals.get(k) || 0) + n);
    return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([key, total]) => ({
      key, total,
      variations: exp.variations.map((v) => {
        const n = nOf(v.id);
        const c = per.get(v.id)[field].get(key) || 0;
        return { variation_id: v.id, visitors: c, share: n ? c / n : 0 };
      }),
    }));
  };

  const alpha = 1 - cfg.confidence;
  const reachedAt = (vid, k) => (k < 0 ? nOf(vid) : per.get(vid).funnel[k]);
  const others = exp.variations.filter((v) => v.id !== control.id);
  const adjust = (ps) => (cfg.correction === "none" ? ps : stats.holmAdjust(ps));
  // Intervals widened for the number of comparisons (Bonferroni), so "interval crosses 0"
  // never disagrees with the corrected significance call.
  const ciConfidence = cfg.correction === "none" || others.length < 2 ? cfg.confidence : 1 - (1 - cfg.confidence) / others.length;
  const funnelOut = funnel.map((step, k) => {
    const cA = per.get(control.id).funnel[k];
    const nA = nOf(control.id);
    const pvals = others.map((v) => stats.twoProportionZTest(cA, nA, per.get(v.id).funnel[k], nOf(v.id))[1]);
    const adjusted = adjust(pvals);
    // Step-to-step: of those who reached the previous step, how many reached this one.
    const sA = reachedAt(control.id, k - 1);
    const stepP = others.map((v) => stats.twoProportionZTest(cA, sA, per.get(v.id).funnel[k], reachedAt(v.id, k - 1))[1]);
    const stepAdj = adjust(stepP);
    return {
      ...step,
      variations: exp.variations.map((v) => {
        const n = nOf(v.id);
        const reached = per.get(v.id).funnel[k];
        const prev = k === 0 ? n : per.get(v.id).funnel[k - 1];
        const rate = n ? reached / n : 0;
        const out = { variation_id: v.id, reached, rate, step_rate: prev ? reached / prev : 0 };
        if (v.id !== control.id) {
          const i = others.indexOf(v);
          const cRate = nA ? cA / nA : 0;
          out.lift = cRate ? rate / cRate - 1 : null;
          out.lift_ci = stats.relativeLiftInterval(cA, nA, reached, n, ciConfidence);
          out.p_value = pvals[i];
          out.p_adjusted = adjusted[i];
          out.significant = adjusted[i] < alpha;
          const cStep = sA ? cA / sA : 0;
          out.step_lift = cStep && prev ? out.step_rate / cStep - 1 : null;
          out.step_lift_ci = stats.relativeLiftInterval(cA, sA, reached, prev, ciConfidence);
          out.step_p_adjusted = stepAdj[i];
          out.step_significant = stepAdj[i] < alpha;
        }
        return out;
      }),
    };
  });

  return {
    experiment_id: exp.id,
    window_days: windowDays,
    main_host: mainHost,
    truncated,
    funnel: funnelOut,
    interval_confidence: ciConfidence,
    summary: exp.variations.map((v) => {
      const p = per.get(v.id);
      const n = nOf(v.id);
      return {
        variation_id: v.id, name: v.name, is_control: !!v.is_control, exposed: n,
        continued: p.continued, continued_rate: n ? p.continued / n : 0,
        exited: p.exited, exited_rate: n ? p.exited / n : 0,
        no_activity: Math.max(0, n - p.continued - p.exited), no_activity_rate: n ? Math.max(0, n - p.continued - p.exited) / n : 0,
        pages_per_visitor: n ? p.pages / n : 0,
      };
    }),
    next_steps: table("next"),
    paths: table("paths"),
    exits: table("exits"),
    domains: table("hosts"),
  };
}

/** Rows for the journeys export: every tracked step after each visitor's exposure. */
export async function* journeyRows(exp) {
  const keys = new Map(exp.variations.map((v) => [v.id, v.key]));
  const windowDays = Number(experimentSettings(exp).journey_window_days) || DEFAULT_WINDOW_DAYS;
  let lastId = 0;
  const seen = new Map(); // visitor -> { anchored, step }
  for (;;) {
    const rows = await db("events as e")
      .join("assignments as a", (j) => j.on("a.visitor_id", "=", "e.visitor_id").andOn("a.experiment_id", "=", db.raw("?", [exp.id])))
      .where("e.site_id", exp.site_id)
      .whereIn("e.type", ["exposure", "pageview", "exit", "custom", "goal", "click"])
      .where("e.ts", ">=", db.ref("a.first_seen"))
      .where("e.id", ">", lastId)
      .select("e.*", "a.variation_id as assigned_variation_id", "a.first_seen")
      .orderBy("e.id").limit(5000);
    if (!rows.length) return;
    for (const r of rows) {
      lastId = r.id;
      if (isQa(r.props)) continue;
      if (Date.parse(r.ts) > Date.parse(r.first_seen) + windowDays * 86400000) continue;
      let s = seen.get(r.visitor_id);
      if (!s) seen.set(r.visitor_id, (s = { anchored: false, step: 0 }));
      if (!s.anchored) {
        if (!(r.type === "exposure" && r.experiment_id === exp.id)) continue;
        s.anchored = true;
      }
      yield {
        visitor_id: r.visitor_id, variation_id: r.assigned_variation_id, variation_key: keys.get(r.assigned_variation_id) ?? null,
        step: s.step++, ts: r.ts, type: r.type,
        url: r.type === "exit" ? r.selector : r.url,
        detail: r.type === "click" ? r.element_text || r.selector : r.type === "custom" ? r.selector
          : r.type === "goal" ? String(r.goal_id ?? "") : r.type === "exit" ? r.element_text : "",
        session_id: r.session_id,
      };
    }
  }
}
