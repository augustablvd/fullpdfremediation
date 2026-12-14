/** Turns raw assignments/conversions into a decision-ready results report. */
import * as stats from "./stats.js";
import { db, now, num } from "./db.js";

export const DEFAULT_SETTINGS = {
  confidence: 0.95, // significance threshold (1 - alpha)
  power: 0.8,
  mde: 0.1, // relative minimum detectable effect for planning
  min_runtime_days: 7, // full business cycle before calling a test
  min_conversions: 25, // per arm before any call is made
  stats_engine: "sequential", // sequential | frequentist | bayesian
  correction: "holm", // holm | none
  daily_visitors: null, // optional estimate for pre-launch planning
};

export function experimentSettings(exp) {
  const merged = { ...DEFAULT_SETTINGS };
  for (const [k, v] of Object.entries(exp.settings || {})) if (v !== null && v !== undefined) merged[k] = v;
  return merged;
}

function runtimeDays(exp) {
  if (!exp.started_at) return 0;
  const end = exp.ended_at ? Date.parse(exp.ended_at) : Date.now();
  return Math.max(0, (end - Date.parse(exp.started_at)) / 86400000);
}

const safe = (x) => (typeof x === "number" && !Number.isFinite(x) ? null : x);
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const signedPct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;

async function visitorCounts(expId, trx = db) {
  const rows = await trx("assignments").select("variation_id").count({ n: "*" })
    .where({ experiment_id: expId }).groupBy("variation_id");
  return new Map(rows.map((r) => [r.variation_id, num(r.n)]));
}

export async function analyze(exp, { includeSeries = true } = {}) {
  const cfg = experimentSettings(exp);
  const conf = Number(cfg.confidence);
  const variations = exp.variations || [];
  const goals = exp.goals || [];
  if (!variations.length) return { experiment_id: exp.id, variations: [], goals: [], recommendation: null };
  const control = variations.find((v) => v.is_control) || variations[0];
  const ordered = [control, ...variations.filter((v) => v.id !== control.id)];

  const visitors = await visitorCounts(exp.id);
  const convRows = await db("conversions")
    .select("goal_id", "variation_id")
    .count({ uniq: "*" })
    .sum({ total: "count" })
    .sum({ rev: "revenue" })
    .select(db.raw("sum(revenue * revenue) as revsq"))
    .where({ experiment_id: exp.id })
    .groupBy("goal_id", "variation_id");
  const conv = new Map();
  for (const r of convRows) {
    if (!conv.has(r.goal_id)) conv.set(r.goal_id, new Map());
    conv.get(r.goal_id).set(r.variation_id, {
      unique: num(r.uniq), total: num(r.total), revenue: num(r.rev), revsq: num(r.revsq),
    });
  }

  const primary = goals.find((g) => g.id === exp.primary_goal_id) || goals.find((g) => g.is_primary) || goals[0] || null;
  const weights = ordered.map((v) => Math.max(v.weight, 0));
  const srm = exp.allocation !== "bandit"
    ? stats.srmCheck(ordered.map((v) => visitors.get(v.id) || 0), weights)
    : { chi2: 0, p_value: 1, mismatch: false, skipped: "bandit" };

  const goalReports = goals.map((g) => goalReport(g, ordered, visitors, conv.get(g.id) || new Map(), cfg));
  const primaryReport = primary ? goalReports.find((r) => r.goal_id === primary.id) : null;
  let total = 0;
  for (const n of visitors.values()) total += n;

  const report = {
    experiment_id: exp.id,
    status: exp.status,
    type: exp.type,
    generated_at: now(),
    runtime_days: round(runtimeDays(exp), 2),
    settings: cfg,
    total_visitors: total,
    variations: ordered.map((v) => ({
      id: v.id, key: v.key, name: v.name, is_control: v.id === control.id, visitors: visitors.get(v.id) || 0,
      weight: v.weight,
    })),
    primary_goal_id: primary ? primary.id : null,
    goals: goalReports,
    srm,
    power: powerReport(primaryReport, ordered, visitors, cfg, exp),
  };
  report.recommendation = recommend(report, primaryReport, cfg);
  if (exp.type === "mvt" && (exp.factors || []).length && primary) {
    report.mvt = mainEffects(exp, ordered, visitors, conv.get(primary.id) || new Map(), conf);
  }
  if (includeSeries && primary) {
    report.timeseries = await timeseries(exp, ordered, primary.id);
    report.segments = await segments(exp, ordered, primary.id);
  }
  return report;
}

function goalReport(goal, ordered, visitors, gconv, cfg) {
  const conf = Number(cfg.confidence);
  const control = ordered[0];
  const nC = visitors.get(control.id) || 0;
  const cC = gconv.get(control.id)?.unique || 0;
  const rateC = nC ? cC / nC : 0;
  // mSPRT mixing variance: centred on the effect size we plan to detect.
  const tau = Math.max(rateC, 0.01) * Number(cfg.mde);
  const tau2 = Math.max(tau * tau, 1e-6);

  const arms = ordered.map((v) => [v, visitors.get(v.id) || 0,
    gconv.get(v.id) || { unique: 0, total: 0, revenue: 0, revsq: 0 }]);
  const bayes = stats.bayesianSummary(arms.map(([, n, g]) => [g.unique, n]), 0);
  const rows = [];
  const pvals = [];
  arms.forEach(([v, n, g], i) => {
    const c = g.unique;
    const rate = n ? c / n : 0;
    const row = {
      variation_id: v.id, key: v.key, name: v.name, is_control: i === 0,
      visitors: n, conversions: c, total_events: g.total,
      rate, rate_ci: stats.wilsonInterval(c, n, conf),
      prob_best: bayes[i].prob_best, expected_loss: bayes[i].expected_loss,
    };
    if (goal.type === "revenue" || g.revenue) {
      const [mean, variance] = stats.meanVarFromSums(g.revenue, g.revsq, n);
      row.revenue = { total: g.revenue, per_visitor: mean, per_conversion: c ? g.revenue / c : 0, variance };
    }
    if (i > 0) {
      const [z, p] = stats.twoProportionZTest(cC, nC, c, n);
      const seq = stats.msprt(cC, nC, c, n, tau2, conf);
      Object.assign(row, {
        lift: rateC ? rate / rateC - 1 : null,
        lift_ci: stats.relativeLiftInterval(cC, nC, c, n, conf),
        abs_diff: rate - rateC,
        abs_diff_ci: stats.diffInterval(cC, nC, c, n, conf),
        z, p_value: p,
        seq_p_value: seq.p_value, seq_ci: seq.ci,
        prob_beat_control: bayes[i].prob_beat_control,
      });
      if (row.revenue && rows[0].revenue) {
        const rc = rows[0].revenue;
        const [t, df, rp] = stats.welchTTest(rc.per_visitor, rc.variance, nC, row.revenue.per_visitor,
          row.revenue.variance, n);
        Object.assign(row.revenue, {
          lift: rc.per_visitor ? row.revenue.per_visitor / rc.per_visitor - 1 : null, t, df, p_value: rp,
        });
      }
      pvals.push(p);
    }
    rows.push(row);
  });

  const adjusted = cfg.correction === "holm" && pvals.length > 1 ? stats.holmAdjust(pvals) : pvals;
  const alpha = 1 - conf;
  const engine = cfg.stats_engine;
  rows.slice(1).forEach((row, j) => {
    const adj = adjusted[j];
    row.p_adjusted = adj;
    let sig;
    if (engine === "bayesian") {
      const pb = row.prob_beat_control || 0;
      sig = pb >= conf || pb <= 1 - conf;
    } else if (engine === "frequentist") {
      sig = adj < alpha;
    } else {
      // sequential — Bonferroni on always-valid p-values
      const m = cfg.correction === "holm" ? pvals.length : 1;
      sig = Math.min(1, row.seq_p_value * m) < alpha;
    }
    row.significant = !!sig;
    row.direction = row.abs_diff > 0 ? "up" : row.abs_diff < 0 ? "down" : "flat";
    row.confidence = engine === "bayesian"
      ? Math.max(row.prob_beat_control || 0, 1 - (row.prob_beat_control || 0))
      : 1 - (engine === "sequential" ? row.seq_p_value : adj);
  });
  for (const row of rows) for (const [k, v] of Object.entries(row)) row[k] = safe(v);
  return { goal_id: goal.id, name: goal.name, type: goal.type, is_primary: !!goal.is_primary, engine, variations: rows };
}

function powerReport(primaryReport, ordered, visitors, cfg, exp) {
  const conf = Number(cfg.confidence);
  const power = Number(cfg.power);
  const mde = Number(cfg.mde);
  const k = ordered.length;
  const comparisons = cfg.correction === "holm" ? Math.max(1, k - 1) : 1;
  const out = { comparisons, mde };
  let baseline = null;
  if (primaryReport) {
    const ctrl = primaryReport.variations[0];
    baseline = ctrl.visitors >= 100 && ctrl.conversions > 0 ? ctrl.rate : null;
  }
  out.baseline_rate = baseline;
  if (!baseline) {
    out.note = "Need at least 100 control visitors with a conversion to estimate the baseline.";
    return out;
  }
  const required = stats.sampleSizePerVariant(baseline, mde, conf, power, comparisons);
  const currentMin = Math.min(...ordered.map((v) => visitors.get(v.id) || 0));
  const days = runtimeDays(exp);
  const total = ordered.reduce((s, v) => s + (visitors.get(v.id) || 0), 0);
  const daily = days >= 0.5 ? total / days : null;
  Object.assign(out, {
    required_per_variant: required,
    current_min_per_variant: currentMin,
    progress: required ? Math.min(1, currentMin / required) : null,
    daily_visitors: daily,
    detectable_mde_now: safe(stats.minimumDetectableEffect(baseline, currentMin, conf, power, comparisons)),
  });
  if (required && daily) {
    const remaining = Math.max(0, required * k - total);
    out.est_days_remaining = remaining ? Math.ceil(remaining / daily) : 0;
  }
  const others = primaryReport.variations.slice(1);
  if (others.length) {
    const best = others.reduce((a, b) => (b.rate > a.rate ? b : a));
    out.observed_power = safe(stats.achievedPower(baseline, best.rate, visitors.get(ordered[0].id) || 0,
      best.visitors, conf));
  }
  return out;
}

function recommend(report, primary, cfg) {
  if (!primary) return { status: "no_goal", message: "Add a primary goal to evaluate this experiment." };
  const rows = primary.variations;
  const minConv = parseInt(cfg.min_conversions, 10);
  if (report.srm.mismatch) {
    return {
      status: "srm_warning",
      message: `Sample ratio mismatch (p=${Number(report.srm.p_value.toPrecision(2))}). Traffic split doesn't match ` +
        "configured weights — check redirects, bot traffic, caching or targeting before trusting results.",
    };
  }
  if (rows.some((r) => r.visitors < 100 || r.conversions < minConv)) {
    return {
      status: "collecting",
      message: `Collecting data: each variation needs ≥100 visitors and ≥${minConv} conversions on the primary goal ` +
        "before any call is made.",
    };
  }
  const sig = rows.slice(1).filter((r) => r.significant);
  const winners = sig.filter((r) => r.direction === "up").sort((a, b) => b.rate - a.rate);
  const losers = sig.filter((r) => r.direction === "down");
  const runtimeOk = report.runtime_days >= Number(cfg.min_runtime_days);
  const pw = report.power || {};
  if (winners.length) {
    const w = winners[0];
    const lift = w.lift !== null && w.lift !== undefined ? signedPct(w.lift) : "positive";
    if (!runtimeOk) {
      return {
        status: "trending_winner", variation_id: w.variation_id,
        message: `'${w.name}' is significant (${lift}) but the test has run ${report.runtime_days.toFixed(1)} of ` +
          `${cfg.min_runtime_days} minimum days. Keep running through a full business cycle to avoid ` +
          "novelty/day-of-week bias.",
      };
    }
    return { status: "winner", variation_id: w.variation_id, message: `'${w.name}' wins on the primary goal (${lift} relative lift).` };
  }
  if (losers.length && losers.length === rows.length - 1) {
    return { status: "loser", message: "All variations perform significantly worse than control. Keep control." };
  }
  if (pw.progress !== null && pw.progress !== undefined && pw.progress >= 1 && runtimeOk) {
    return {
      status: "inconclusive",
      message: "Reached planned sample size with no significant difference. Any true effect is likely smaller than " +
        `±${((pw.detectable_mde_now || 0) * 100).toFixed(1)}%. Stop and iterate on a bolder hypothesis.`,
    };
  }
  const eta = pw.est_days_remaining;
  return {
    status: "keep_running",
    message: "No significant difference yet. Keep running" + (eta ? ` (~${eta} more days to reach planned sample).` : "."),
  };
}

/** Per-factor marginal performance for full-factorial MVT. */
function mainEffects(exp, ordered, visitors, gconv, conf) {
  const out = (exp.factors || []).map((factor, fi) => {
    const agg = (factor.levels || []).map((level, li) => {
      let n = 0;
      let c = 0;
      for (const v of ordered) {
        const fl = v.factor_levels || [];
        if (fi < fl.length && fl[fi] === li) {
          n += visitors.get(v.id) || 0;
          c += gconv.get(v.id)?.unique || 0;
        }
      }
      return { level: li, name: level.name ?? `Level ${li}`, visitors: n, conversions: c, rate: n ? c / n : 0 };
    });
    const base = agg[0];
    for (const a of agg.slice(1)) {
      const [, p] = stats.twoProportionZTest(base.conversions, base.visitors, a.conversions, a.visitors);
      a.lift = base.rate ? a.rate / base.rate - 1 : null;
      a.p_value = p;
      a.significant = p < 1 - conf;
    }
    const rates = agg.map((a) => a.rate);
    return {
      factor: factor.name ?? `Factor ${fi + 1}`, levels: agg,
      importance: rates.length ? Math.max(...rates) - Math.min(...rates) : 0,
    };
  });
  const total = out.reduce((s, f) => s + f.importance, 0) || 1;
  for (const f of out) f.importance_share = f.importance / total;
  return out;
}

async function timeseries(exp, ordered, goalId) {
  const vis = await db("assignments").select(db.raw("substr(first_seen, 1, 10) as d"), "variation_id")
    .count({ n: "*" }).where({ experiment_id: exp.id }).groupBy("d", "variation_id");
  const cv = await db("conversions").select(db.raw("substr(first_at, 1, 10) as d"), "variation_id")
    .count({ n: "*" }).where({ experiment_id: exp.id, goal_id: goalId }).groupBy("d", "variation_id");
  const days = [...new Set([...vis, ...cv].map((r) => r.d))].sort();
  const vmap = new Map(vis.map((r) => [`${r.d}|${r.variation_id}`, num(r.n)]));
  const cmap = new Map(cv.map((r) => [`${r.d}|${r.variation_id}`, num(r.n)]));
  const series = ordered.map((v) => {
    let cumN = 0;
    let cumC = 0;
    const points = days.map((d) => {
      const n = vmap.get(`${d}|${v.id}`) || 0;
      const c = cmap.get(`${d}|${v.id}`) || 0;
      cumN += n;
      cumC += c;
      return { date: d, visitors: n, conversions: c, cum_visitors: cumN, cum_conversions: cumC,
        cum_rate: cumN ? cumC / cumN : 0 };
    });
    return { variation_id: v.id, name: v.name, points };
  });
  return { days, series };
}

async function segments(exp, ordered, goalId) {
  const out = {};
  for (const dim of ["device", "browser", "is_new"]) {
    const vis = await db("assignments").select({ seg: dim }, "variation_id").count({ n: "*" })
      .where({ experiment_id: exp.id }).groupBy(dim, "variation_id");
    const cv = await db("conversions as c")
      .join("assignments as a", function on() {
        this.on("a.experiment_id", "=", "c.experiment_id").andOn("a.visitor_id", "=", "c.visitor_id");
      })
      .select({ seg: `a.${dim}`, variation_id: "c.variation_id" }).count({ n: "*" })
      .where({ "c.experiment_id": exp.id, "c.goal_id": goalId })
      .groupBy(`a.${dim}`, "c.variation_id");
    const cmap = new Map(cv.map((r) => [`${r.seg}|${r.variation_id}`, num(r.n)]));
    const segs = new Map();
    for (const r of vis) {
      if (!segs.has(r.seg)) segs.set(r.seg, new Map());
      segs.get(r.seg).set(r.variation_id, num(r.n));
    }
    const rows = [];
    for (const [seg, nm] of segs) {
      const nC = nm.get(ordered[0].id) || 0;
      const cC = cmap.get(`${seg}|${ordered[0].id}`) || 0;
      const vrows = ordered.map((v) => {
        const n = nm.get(v.id) || 0;
        const c = cmap.get(`${seg}|${v.id}`) || 0;
        const r = { variation_id: v.id, name: v.name, visitors: n, conversions: c, rate: n ? c / n : 0 };
        if (v.id !== ordered[0].id) {
          r.lift = nC && cC ? r.rate / (cC / nC) - 1 : null;
          r.p_value = stats.twoProportionZTest(cC, nC, c, n)[1];
        }
        return r;
      });
      const label = dim === "is_new" ? (Number(seg) ? "new" : "returning") : seg || "unknown";
      rows.push({ segment: label, variations: vrows });
    }
    out[dim] = rows;
  }
  out.note = "Segment results are exploratory — not corrected for multiple comparisons.";
  return out;
}

/** Top clicked elements per variation (from click-tracking events). */
export async function clickReport(exp, limitEvents = 200000) {
  let q = db("events").select("selector", "element_text", "props", "x", "y")
    .where({ site_id: exp.site_id, type: "click" });
  if (exp.started_at) q = q.where("ts", ">=", exp.started_at);
  if (exp.ended_at) q = q.where("ts", "<=", exp.ended_at);
  const rows = await q.orderBy("id", "desc").limit(limitEvents);
  const counts = new Map();
  const texts = new Map();
  const points = new Map();
  const key = String(exp.id);
  for (const r of rows) {
    let props = {};
    try {
      props = JSON.parse(r.props || "{}") || {};
    } catch { /* ignore malformed */ }
    const varId = parseInt(props.exps?.[key], 10);
    if (!varId) continue;
    if (!counts.has(varId)) counts.set(varId, new Map());
    const m = counts.get(varId);
    m.set(r.selector, (m.get(r.selector) || 0) + 1);
    if (!texts.has(r.selector)) texts.set(r.selector, r.element_text || "");
    if (!points.has(varId)) points.set(varId, []);
    if (r.x !== null && r.y !== null && points.get(varId).length < 5000) {
      points.get(varId).push([round(r.x, 4), Math.round(r.y)]);
    }
  }
  return {
    variations: exp.variations.map((v) => ({
      variation_id: v.id,
      name: v.name,
      top_elements: [...(counts.get(v.id) || new Map()).entries()]
        .sort((a, b) => b[1] - a[1]).slice(0, 25)
        .map(([selector, clicks]) => ({ selector, text: texts.get(selector) || "", clicks })),
      points: points.get(v.id) || [],
    })),
  };
}

/** Thompson-sampling reallocation on the primary goal. Persists new weights. */
export async function banditReweight(exp) {
  const goalId = exp.primary_goal_id || exp.goals.find((g) => g.is_primary)?.id;
  if (!goalId || !exp.variations.length) return null;
  const visitors = await visitorCounts(exp.id);
  const convs = await db("conversions").select("variation_id").count({ n: "*" })
    .where({ experiment_id: exp.id, goal_id: goalId }).groupBy("variation_id");
  const cmap = new Map(convs.map((r) => [r.variation_id, num(r.n)]));
  const weights = stats.thompsonWeights(exp.variations.map((v) => [cmap.get(v.id) || 0, visitors.get(v.id) || 0]));
  await db.transaction(async (trx) => {
    for (let i = 0; i < exp.variations.length; i++) {
      const w = round(weights[i] * 100, 3);
      exp.variations[i].weight = w;
      await trx("variations").where({ id: exp.variations[i].id }).update({ weight: w });
    }
    exp.bandit_updated_at = now();
    await trx("experiments").where({ id: exp.id }).update({ bandit_updated_at: exp.bandit_updated_at });
  });
  return weights;
}
