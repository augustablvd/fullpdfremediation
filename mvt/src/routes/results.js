import { Router } from "express";
import * as stats from "../stats.js";
import { analyze, clickReport } from "../analysis.js";
import { journeyReport, journeyRows } from "../journey.js";
import { db, fromRow } from "../db.js";
import { bad, HttpError, intParam, numField } from "../http.js";
import { loadExperiment } from "../models.js";
import { auth } from "../security.js";

const router = Router();

router.get("/experiments/:id/results", auth, async (req, res) => {
  res.json(await analyze(await loadExperiment(intParam(req.params.id))));
});

router.get("/experiments/:id/journey", auth, async (req, res) => {
  res.json(await journeyReport(await loadExperiment(intParam(req.params.id))));
});

router.get("/experiments/:id/clicks", auth, async (req, res) => {
  res.json(await clickReport(await loadExperiment(intParam(req.params.id))));
});

// ------------------------------------------------------------- calculators --
router.post("/tools/sample-size", auth, (req, res) => {
  const b = req.body || {};
  const baseline = numField(b, "baseline_rate");
  const mde = numField(b, "mde");
  const daily = numField(b, "daily_visitors");
  const variations = Math.round(numField(b, "variations", 2));
  const traffic = numField(b, "traffic_percent", 100);
  const confidence = numField(b, "confidence", 0.95);
  const power = numField(b, "power", 0.8);
  const correction = b.correction === undefined ? true : !!b.correction;
  if (!(baseline > 0 && baseline < 1)) throw bad("baseline_rate must be between 0 and 1");
  if (variations < 2) throw bad("variations must be at least 2");
  const plan = stats.planTest(baseline, mde, daily, variations, traffic, confidence, power, correction);
  // MDE detectable in 1, 2, 4 and 8 weeks with this traffic — helps set realistic goals.
  const eligible = (daily * traffic) / 100;
  const comps = correction ? Math.max(1, variations - 1) : 1;
  plan.mde_by_duration = [1, 2, 4, 8].map((weeks) => ({
    weeks,
    mde: stats.minimumDetectableEffect(baseline, Math.floor((eligible * 7 * weeks) / variations), confidence, power, comps),
  }));
  res.json(plan);
});

router.post("/tools/significance", auth, (req, res) => {
  const b = req.body || {};
  const nA = Math.round(numField(b, "control_visitors"));
  const cA = Math.round(numField(b, "control_conversions"));
  const nB = Math.round(numField(b, "variant_visitors"));
  const cB = Math.round(numField(b, "variant_conversions"));
  const confidence = numField(b, "confidence", 0.95);
  const [z, p] = stats.twoProportionZTest(cA, nA, cB, nB);
  const bayes = stats.bayesianSummary([[cA, nA], [cB, nB]]);
  const ra = nA ? cA / nA : 0;
  const rb = nB ? cB / nB : 0;
  res.json({
    control_rate: ra, variant_rate: rb, lift: ra ? rb / ra - 1 : null,
    lift_ci: stats.relativeLiftInterval(cA, nA, cB, nB, confidence),
    abs_diff_ci: stats.diffInterval(cA, nA, cB, nB, confidence),
    z, p_value: p, significant: p < 1 - confidence,
    prob_beat_control: bayes[1].prob_beat_control,
    srm: stats.srmCheck([nA, nB], [1, 1]),
    power: ra ? stats.achievedPower(ra, rb, nA, nB, confidence) : null,
  });
});

// ------------------------------------------------------------------ export --
const EVENT_COLUMNS = ["id", "ts", "type", "visitor_id", "session_id", "experiment_id", "variation_id", "goal_id", "url",
  "selector", "element_text", "x", "y", "value", "device", "browser", "country", "referrer", "props"];

const eventRow = (e) => {
  const r = fromRow("events", e);
  const out = {};
  for (const c of EVENT_COLUMNS) out[c] = r[c] ?? null;
  return out;
};

/** Page through a query by primary key so exports of millions of rows use constant memory. */
async function* paged(buildQuery, map, pageSize = 2000) {
  let lastId = 0;
  for (;;) {
    const rows = await buildQuery().where("id", ">", lastId).orderBy("id").limit(pageSize);
    for (const r of rows) yield map(r);
    if (rows.length < pageSize) return;
    lastId = rows[rows.length - 1].id;
  }
}

function csvCell(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") v = JSON.stringify(v);
  if (typeof v === "boolean") v = v ? "True" : "False";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function stream(res, rows, columns, format, filename) {
  const types = { csv: "text/csv; charset=utf-8", ndjson: "application/x-ndjson", json: "application/json" };
  if (!types[format]) throw bad("format must be csv, json or ndjson");
  res.setHeader("Content-Type", types[format]);
  res.setHeader("Content-Disposition", `attachment; filename="${filename}.${format}"`);
  const write = (s) => (res.write(s) ? null : new Promise((r) => res.once("drain", r)));
  if (format === "csv") await write(columns.join(",") + "\r\n");
  if (format === "json") await write("[");
  let first = true;
  for await (const r of rows) {
    if (format === "csv") await write(columns.map((c) => csvCell(r[c])).join(",") + "\r\n");
    else if (format === "ndjson") await write(JSON.stringify(r) + "\n");
    else await write((first ? "" : ",") + JSON.stringify(r));
    first = false;
  }
  if (format === "json") await write("]");
  res.end();
}

const asIso = (s) => {
  const t = Date.parse(s.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(s) ? s : s + "Z");
  if (Number.isNaN(t)) throw bad(`Invalid date: ${s}`);
  return new Date(t).toISOString();
};

/** Raw event stream (exposures, pageviews, clicks, goals, custom events). */
router.get("/export/events", auth, async (req, res) => {
  const siteId = intParam(req.query.site_id, "site_id");
  const { experiment_id: expId, type, from, to } = req.query;
  const build = () => {
    let q = db("events").where({ site_id: siteId });
    if (expId) q = q.where({ experiment_id: intParam(expId, "experiment_id") });
    if (type) q = q.whereIn("type", String(type).split(","));
    if (from) q = q.where("ts", ">=", asIso(String(from)));
    if (to) q = q.where("ts", "<=", asIso(String(to)));
    return q;
  };
  build(); // validate parameters before streaming starts
  await stream(res, paged(build, eventRow), EVENT_COLUMNS, String(req.query.format || "csv"), `events_site${siteId}`);
});

router.get("/experiments/:id/export/:kind", auth, async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  const format = String(req.query.format || "csv");
  const keys = new Map(exp.variations.map((v) => [v.id, v.key]));
  const gnames = new Map(exp.goals.map((g) => [g.id, g.name]));
  const kind = req.params.kind;
  if (kind === "assignments") {
    const cols = ["visitor_id", "variation_id", "variation_key", "first_seen", "device", "browser", "country", "source", "is_new"];
    const rows = paged(() => db("assignments").where({ experiment_id: exp.id }), (a) => ({
      visitor_id: a.visitor_id, variation_id: a.variation_id, variation_key: keys.get(a.variation_id) ?? null,
      first_seen: a.first_seen, device: a.device, browser: a.browser, country: a.country, source: a.source,
      is_new: !!a.is_new,
    }));
    return stream(res, rows, cols, format, `experiment${exp.id}_assignments`);
  }
  if (kind === "conversions") {
    const cols = ["visitor_id", "variation_id", "variation_key", "goal_id", "goal_name", "first_at", "count", "revenue"];
    const rows = paged(() => db("conversions").where({ experiment_id: exp.id }), (c) => ({
      visitor_id: c.visitor_id, variation_id: c.variation_id, variation_key: keys.get(c.variation_id) ?? null,
      goal_id: c.goal_id, goal_name: gnames.get(c.goal_id) ?? null, first_at: c.first_at, count: c.count, revenue: c.revenue,
    }));
    return stream(res, rows, cols, format, `experiment${exp.id}_conversions`);
  }
  if (kind === "events") {
    return stream(res, paged(() => db("events").where({ experiment_id: exp.id }), eventRow), EVENT_COLUMNS, format,
      `experiment${exp.id}_events`);
  }
  if (kind === "journeys") {
    const cols = ["visitor_id", "variation_id", "variation_key", "step", "ts", "type", "url", "detail", "session_id"];
    return stream(res, journeyRows(exp), cols, format, `experiment${exp.id}_journeys`);
  }
  if (kind === "summary") {
    const report = await analyze(exp, { includeSeries: false });
    if (format === "json") return res.json(report);
    const cols = ["goal", "goal_type", "variation", "is_control", "visitors", "conversions", "rate", "rate_ci_low",
      "rate_ci_high", "lift", "lift_ci_low", "lift_ci_high", "p_value", "p_adjusted", "seq_p_value",
      "prob_beat_control", "prob_best", "significant", "revenue_total", "revenue_per_visitor"];
    const rows = [];
    for (const g of report.goals) {
      for (const r of g.variations) {
        rows.push({
          goal: g.name, goal_type: g.type, variation: r.name, is_control: r.is_control, visitors: r.visitors,
          conversions: r.conversions, rate: r.rate, rate_ci_low: r.rate_ci[0], rate_ci_high: r.rate_ci[1],
          lift: r.lift, lift_ci_low: r.lift_ci?.[0], lift_ci_high: r.lift_ci?.[1], p_value: r.p_value,
          p_adjusted: r.p_adjusted, seq_p_value: r.seq_p_value, prob_beat_control: r.prob_beat_control,
          prob_best: r.prob_best, significant: r.significant, revenue_total: r.revenue?.total,
          revenue_per_visitor: r.revenue?.per_visitor,
        });
      }
    }
    return stream(res, rows, cols, format, `experiment${exp.id}_summary`);
  }
  throw new HttpError(404, "Unknown export (assignments, conversions, events, journeys, summary)");
});

export default router;
