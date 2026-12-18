import { Router } from "express";
import { db, fromRow, insert, now, toRow, update } from "../db.js";
import { arr, bad, clamp, has, intParam, numField, obj, reqStr, str } from "../http.js";
import { experimentDict, goalDict, loadExperiment, loadGoal, loadSite, loadVariation, siteSettings, variationDict } from "../models.js";
import { splitCode, targetSelector } from "../targeting.js";
import { audit, auth, requireRole } from "../security.js";
import { invalidate, makePreviewToken } from "../snippet.js";
import { CHANGE_ACTIONS } from "../ai.js";
import { cleanFunnel } from "../journey.js";

const router = Router();

const EXPERIMENT_TYPES = ["ab", "mvt", "split_url"];
const GOAL_TYPES = ["click", "custom", "engagement", "form_submit", "pageview", "revenue", "scroll_depth", "time_on_page"];
const URL_RULE_TYPES = ["all", "exact", "contains", "starts_with", "regex", "simple"];
export const MAX_MVT_COMBINATIONS = 64;

async function changed(exp) {
  const site = await db("sites").where({ id: exp.site_id }).first();
  if (site) invalidate(site.site_key);
}

export function validateRules(rules) {
  return (rules || []).map((r) => {
    const type = r?.type ?? "simple";
    if (!URL_RULE_TYPES.includes(type)) throw bad(`Unknown URL rule type '${type}'`);
    const value = String(r?.value ?? "");
    if (type === "regex") {
      try {
        new RegExp(value); // eslint-disable-line no-new
      } catch (e) {
        throw bad(`Invalid regex: ${e.message}`);
      }
    }
    return { type, value, include: r?.include !== false };
  });
}

export function validateChanges(changes) {
  return (changes || []).map((c) => {
    if (!CHANGE_ACTIONS.includes(c?.action)) throw bad(`Unknown change action '${c?.action}'`);
    if (!c.selector) throw bad("Each change needs a selector");
    return { selector: String(c.selector), action: c.action, name: String(c.name ?? ""), value: String(c.value ?? "") };
  });
}

// ------------------------------------------------------------- experiments --
router.get("/sites/:id/experiments", auth, async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  let q = db("experiments").where({ site_id: site.id });
  if (req.query.status) q = q.where({ status: String(req.query.status) });
  const rows = await q.orderBy("id", "desc");
  const counts = async (table) => new Map((await db(table).select("experiment_id").count({ n: "*" })
    .whereIn("experiment_id", rows.map((r) => r.id)).groupBy("experiment_id")).map((r) => [r.experiment_id, Number(r.n)]));
  const [vc, gc] = [await counts("variations"), await counts("goals")];
  res.json(rows.map((r) => {
    const d = experimentDict(fromRow("experiments", r), false);
    return { ...d, variation_count: vc.get(r.id) || 0, goal_count: gc.get(r.id) || 0 };
  }));
});

router.post("/sites/:id/experiments", requireRole("editor"), async (req, res) => {
  const site = await loadSite(intParam(req.params.id));
  const b = req.body || {};
  const type = str(b, "type", "ab");
  const allocation = str(b, "allocation", "fixed");
  const activation = str(b, "activation", "immediate");
  if (!EXPERIMENT_TYPES.includes(type)) throw bad("type must be ab, mvt or split_url");
  if (!["fixed", "bandit"].includes(allocation)) throw bad("allocation must be fixed or bandit");
  if (!["immediate", "manual", "spa"].includes(activation)) throw bad("activation must be immediate, manual or spa");
  let rules = validateRules(arr(b, "url_rules"));
  const controlUrl = str(b, "control_url", "");
  if (!rules.length && controlUrl) rules = [{ type: "simple", value: controlUrl, include: true }];
  const ts = now();
  const id = await db.transaction(async (trx) => {
    const expId = await insert("experiments", {
      site_id: site.id, name: reqStr(b, "name").trim() || "Untitled experiment", type, allocation, activation,
      hypothesis: str(b, "hypothesis", ""), description: str(b, "description", ""), url_rules: rules,
      audience: obj(b, "audience"), traffic_percent: clamp(numField(b, "traffic_percent", 100), 0, 100),
      exclusion_group: str(b, "exclusion_group", "").trim(), settings: obj(b, "settings"), factors: [],
      status: "draft", created_at: ts, updated_at: ts,
    }, trx);
    if (type === "mvt") {
      const factors = [
        { name: "Headline", levels: [{ name: "Original" }, { name: "Variant B" }] },
        { name: "Call to action", levels: [{ name: "Original" }, { name: "Variant B" }] },
      ];
      await update("experiments", expId, { factors }, trx);
      await regenerateMvt(await loadExperiment(expId, trx), trx);
    } else {
      await insert("variations", { experiment_id: expId, key: "control", name: "Control (original)", is_control: true, weight: 50, changes: [], factor_levels: [] }, trx);
      await insert("variations", { experiment_id: expId, key: "b", name: "Variation B", weight: 50, changes: [], factor_levels: [] }, trx);
    }
    await audit(req.user, "experiment.create", "experiment", expId, { name: b.name, type }, trx);
    return expId;
  });
  res.json(experimentDict(await loadExperiment(id)));
});

router.get("/experiments/:id", auth, async (req, res) => {
  res.json(experimentDict(await loadExperiment(intParam(req.params.id))));
});

const PATCHABLE = {
  name: "str", hypothesis: "str", description: "str", allocation: "str", url_rules: "arr", audience: "obj",
  traffic_percent: "num", exclusion_group: "str", activation: "str", settings: "obj", global_css: "str",
  global_js: "str", primary_goal_id: "int",
};

router.patch("/experiments/:id", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  const b = req.body || {};
  const data = {};
  for (const [k, kind] of Object.entries(PATCHABLE)) {
    if (!has(b, k)) continue;
    if (b[k] === null) {
      if (k === "primary_goal_id") data[k] = null;
      continue;
    }
    data[k] = kind === "str" ? str(b, k) : kind === "arr" ? arr(b, k) : kind === "obj" ? obj(b, k) : numField(b, k);
  }
  if ("url_rules" in data) data.url_rules = validateRules(data.url_rules);
  if ("traffic_percent" in data) data.traffic_percent = clamp(data.traffic_percent, 0, 100);
  if ("allocation" in data && !["fixed", "bandit"].includes(data.allocation)) throw bad("allocation must be fixed or bandit");
  if ("activation" in data && !["immediate", "manual", "spa"].includes(data.activation)) {
    throw bad("activation must be immediate, manual or spa");
  }
  if ("settings" in data) {
    data.settings = { ...(exp.settings || {}), ...data.settings };
    if ("funnel" in data.settings) data.settings.funnel = cleanFunnel(data.settings.funnel);
    if ("journey_window_days" in data.settings) {
      const d = Number(data.settings.journey_window_days);
      data.settings.journey_window_days = Number.isFinite(d) && d > 0 ? Math.min(Math.round(d), 90) : null;
    }
  }
  await db.transaction(async (trx) => {
    if (data.primary_goal_id !== undefined && data.primary_goal_id !== null) {
      if (!exp.goals.some((g) => g.id === data.primary_goal_id)) throw bad("Goal does not belong to this experiment");
      for (const g of exp.goals) await trx("goals").where({ id: g.id }).update({ is_primary: g.id === data.primary_goal_id ? 1 : 0 });
    }
    await update("experiments", exp.id, { ...data, updated_at: now() }, trx);
    await audit(req.user, "experiment.update", "experiment", exp.id,
      { fields: Object.keys(data).sort(), while_running: exp.status === "running" }, trx);
  });
  await changed(exp);
  res.json(experimentDict(await loadExperiment(exp.id)));
});

router.delete("/experiments/:id", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (exp.status === "running") throw bad("Pause or stop the experiment before deleting it");
  await db.transaction(async (trx) => {
    await trx("events").where({ experiment_id: exp.id }).del();
    await trx("experiments").where({ id: exp.id }).del();
    await audit(req.user, "experiment.delete", "experiment", exp.id, {}, trx);
  });
  await changed(exp);
  res.json({ ok: true });
});

function launchChecks(exp) {
  const problems = [];
  if (exp.variations.length < 2) problems.push("Add at least two variations.");
  if (!exp.variations.some((v) => v.is_control)) problems.push("Mark one variation as control.");
  if (!exp.goals.length) problems.push("Add at least one goal.");
  else if (!(exp.primary_goal_id || exp.goals.some((g) => g.is_primary))) problems.push("Choose a primary goal.");
  if (exp.variations.some((v) => !v.approved)) problems.push("Review and approve AI-generated variations before launch.");
  if (exp.type === "split_url" && exp.variations.some((v) => !v.is_control && !v.redirect_url)) {
    problems.push("Every split-URL variation needs a redirect URL.");
  }
  if (exp.variations.reduce((s, v) => s + Math.max(v.weight, 0), 0) <= 0) problems.push("Traffic weights must add up to more than zero.");
  return problems;
}

router.post("/experiments/:id/start", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (!["draft", "paused"].includes(exp.status)) throw bad(`Cannot start an experiment that is ${exp.status}. Duplicate it instead.`);
  const problems = launchChecks(exp);
  if (problems.length) throw bad(problems.join(" "));
  const patch = { status: "running", updated_at: now() };
  if (!exp.primary_goal_id) patch.primary_goal_id = exp.goals.find((g) => g.is_primary).id;
  if (exp.status === "draft") patch.started_at = now();
  await update("experiments", exp.id, patch);
  await audit(req.user, "experiment.start", "experiment", exp.id);
  await changed(exp);
  const site = await loadSite(exp.site_id);
  const warning = site.active ? null : "Site is not activated — flip the activation switch to serve this experiment.";
  res.json({ ...experimentDict(await loadExperiment(exp.id)), warning });
});

router.post("/experiments/:id/pause", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (exp.status !== "running") throw bad("Only running experiments can be paused");
  await update("experiments", exp.id, { status: "paused", updated_at: now() });
  await audit(req.user, "experiment.pause", "experiment", exp.id);
  await changed(exp);
  res.json(experimentDict(await loadExperiment(exp.id)));
});

router.post("/experiments/:id/stop", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (!["running", "paused"].includes(exp.status)) throw bad("Experiment is not running");
  const winner = req.body?.winner_variation_id ? Number(req.body.winner_variation_id) : null;
  if (winner && !exp.variations.some((v) => v.id === winner)) throw bad("Winner must be one of this experiment's variations");
  await update("experiments", exp.id, { status: "completed", ended_at: now(), winner_variation_id: winner, updated_at: now() });
  await audit(req.user, "experiment.stop", "experiment", exp.id, { winner });
  await changed(exp);
  res.json(experimentDict(await loadExperiment(exp.id)));
});

router.post("/experiments/:id/archive", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (exp.status === "running") throw bad("Stop the experiment first");
  await update("experiments", exp.id, { status: "archived", updated_at: now() });
  await audit(req.user, "experiment.archive", "experiment", exp.id);
  res.json(experimentDict(await loadExperiment(exp.id)));
});

router.post("/experiments/:id/duplicate", requireRole("editor"), async (req, res) => {
  const src = await loadExperiment(intParam(req.params.id));
  const ts = now();
  const id = await db.transaction(async (trx) => {
    const copy = {};
    for (const k of ["site_id", "type", "allocation", "hypothesis", "description", "url_rules", "audience",
      "traffic_percent", "exclusion_group", "factors", "settings", "activation", "global_css", "global_js"]) copy[k] = src[k];
    const expId = await insert("experiments", { ...copy, name: `${src.name} (copy)`, status: "draft", created_at: ts, updated_at: ts }, trx);
    for (const v of src.variations) {
      const { id: _id, experiment_id: _e, ...rest } = v;
      await insert("variations", { ...rest, experiment_id: expId }, trx);
    }
    let primaryId = null;
    for (const g of src.goals) {
      const { id: _id, experiment_id: _e, ...rest } = g;
      const gid = await insert("goals", { ...rest, experiment_id: expId }, trx);
      if (g.is_primary) primaryId = gid;
    }
    if (primaryId) await update("experiments", expId, { primary_goal_id: primaryId }, trx);
    await audit(req.user, "experiment.duplicate", "experiment", expId, { source: src.id }, trx);
    return expId;
  });
  res.json(experimentDict(await loadExperiment(id)));
});

/** Wipe collected data (e.g. after QA traffic). Irreversible. */
router.delete("/experiments/:id/data", requireRole("admin"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  await db.transaction(async (trx) => {
    for (const t of ["conversions", "assignments", "events"]) await trx(t).where({ experiment_id: exp.id }).del();
    if (exp.status === "running") await trx("experiments").where({ id: exp.id }).update({ started_at: now() });
    await audit(req.user, "experiment.reset_data", "experiment", exp.id, {}, trx);
  });
  res.json({ ok: true });
});

router.post("/experiments/:id/preview", auth, async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  const key = reqStr(req.body, "variation_key");
  if (!exp.variations.some((v) => v.key === key)) throw bad("Unknown variation");
  const token = makePreviewToken(exp.id, key);
  const url = str(req.body, "url", "") || (exp.url_rules || []).find((r) => r.include !== false
    && ["simple", "exact"].includes(r.type) && String(r.value || "").startsWith("http"))?.value || "";
  let link = null;
  if (url) {
    const i = url.indexOf("#");
    const base = i >= 0 ? url.slice(0, i) : url;
    const frag = i >= 0 ? url.slice(i + 1) : "";
    link = base + (base.includes("?") ? "&" : "?") + "ll_preview=" + token + (frag ? "#" + frag : "");
  }
  res.json({ token, url: link, note: "Preview links work for 72h, show drafts, and never record data. Add ?ll_preview=0 to exit." });
});

// -------------------------------------------------------------- variations --
function slug(text, taken) {
  const base = String(text).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "variation";
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  return key;
}

router.post("/experiments/:id/variations", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (exp.type === "mvt") throw bad("MVT variations are generated from factors — edit the factors instead");
  const b = req.body || {};
  const name = reqStr(b, "name");
  const taken = new Set(exp.variations.map((v) => v.key));
  const wanted = str(b, "key", "");
  const key = wanted && !taken.has(wanted) ? wanted : slug(wanted || name, taken);
  const isControl = !!b.is_control;
  const id = await db.transaction(async (trx) => {
    if (isControl) await trx("variations").where({ experiment_id: exp.id }).update({ is_control: 0 });
    const vid = await insert("variations", {
      experiment_id: exp.id, key, name, description: str(b, "description", ""),
      weight: Math.max(0, numField(b, "weight", 50)), css: str(b, "css", ""), js: str(b, "js", ""),
      redirect_url: str(b, "redirect_url", "").trim(), target: str(b, "target", "").trim().slice(0, 500), html: str(b, "html", ""), changes: validateChanges(arr(b, "changes")),
      factor_levels: [], is_control: isControl,
    }, trx);
    await audit(req.user, "variation.create", "variation", vid, { experiment: exp.id, while_running: exp.status === "running" }, trx);
    return vid;
  });
  await changed(exp);
  res.json(variationDict(await loadVariation(id)));
});

router.patch("/variations/:id", requireRole("editor"), async (req, res) => {
  const v = await loadVariation(intParam(req.params.id));
  const exp = await loadExperiment(v.experiment_id);
  const b = req.body || {};
  const data = {};
  for (const k of ["name", "description", "css", "js", "redirect_url"]) if (has(b, k) && b[k] !== null) data[k] = str(b, k);
  if (has(b, "target") && b.target !== null) data.target = str(b, "target").trim().slice(0, 500);
  if (has(b, "html") && b.html !== null) data.html = str(b, "html");
  if (has(b, "code") && b.code !== null) {
    // One code block (HTML + <style> + <script>), as in Adobe Target: split into the parts the runtime applies.
    const rawTarget = data.target ?? v.target ?? "";
    const fallback = (exp.variations.find((x) => x.id !== v.id && x.target) || {}).target || "";
    const site = await loadSite(exp.site_id);
    const parts = splitCode(str(b, "code"), targetSelector(rawTarget || fallback, siteSettings(site).targetAttribute));
    Object.assign(data, parts);
  }
  const html = data.html ?? v.html ?? "";
  if (html.trim()) {
    if (html.length > 200000) throw bad("Section HTML is limited to 200 KB");
    const target = data.target ?? v.target ?? "";
    const shared = exp.variations.some((x) => x.id !== v.id && x.target);
    if (!target && !shared) throw bad("Section HTML replaces the target section, so set a Target section first");
  }
  if (has(b, "weight") && b.weight !== null) data.weight = Math.max(0, numField(b, "weight"));
  if (has(b, "changes") && b.changes !== null) data.changes = validateChanges(arr(b, "changes"));
  if (has(b, "is_control") && b.is_control !== null) data.is_control = !!b.is_control;
  await db.transaction(async (trx) => {
    if (data.is_control) await trx("variations").where({ experiment_id: exp.id }).update({ is_control: 0 });
    await update("variations", v.id, data, trx);
    await audit(req.user, "variation.update", "variation", v.id,
      { fields: Object.keys(data).sort(), while_running: exp.status === "running" }, trx);
  });
  await changed(exp);
  res.json(variationDict(await loadVariation(v.id)));
});

router.post("/variations/:id/approve", requireRole("editor"), async (req, res) => {
  const v = await loadVariation(intParam(req.params.id));
  await update("variations", v.id, { approved: true });
  await audit(req.user, "variation.approve", "variation", v.id);
  await changed(await loadExperiment(v.experiment_id));
  res.json(variationDict(await loadVariation(v.id)));
});

router.delete("/variations/:id", requireRole("editor"), async (req, res) => {
  const v = await loadVariation(intParam(req.params.id));
  const exp = await loadExperiment(v.experiment_id);
  if (exp.status !== "draft") {
    throw bad("Variations can only be deleted while the experiment is a draft (set weight to 0 instead)");
  }
  if (v.is_control) throw bad("Cannot delete the control");
  await db("variations").where({ id: v.id }).del();
  await audit(req.user, "variation.delete", "variation", v.id);
  await changed(exp);
  res.json({ ok: true });
});

// ------------------------------------------------------------------- MVT --
function product(sizes) {
  let combos = [[]];
  for (const n of sizes) {
    const next = [];
    for (const c of combos) for (let i = 0; i < n; i++) next.push([...c, i]);
    combos = next;
  }
  return combos;
}

/** Full-factorial: one variation per combination of factor levels. */
export async function regenerateMvt(exp, trx = db) {
  const factors = exp.factors || [];
  const sizes = factors.map((f) => (f.levels || []).length);
  const combos = sizes.length && sizes.every((n) => n > 0) ? product(sizes) : [];
  if (combos.length > MAX_MVT_COMBINATIONS) {
    throw bad(`${combos.length} combinations is too many (max ${MAX_MVT_COMBINATIONS}). ` +
      "Each combination needs its own sample — reduce factors or levels.");
  }
  const existing = new Map(exp.variations.map((v) => [JSON.stringify(v.factor_levels || []), v]));
  const keep = new Set();
  for (const combo of combos) {
    const css = [];
    const js = [];
    const changes = [];
    const names = [];
    combo.forEach((li, fi) => {
      const f = factors[fi];
      const level = f.levels[li];
      if (level.css) css.push(`/* ${f.name}: ${level.name} */\n${level.css}`);
      if (level.js) js.push(`// ${f.name}: ${level.name}\n${level.js}`);
      changes.push(...(level.changes || []));
      names.push(`${f.name ?? `F${fi + 1}`}: ${level.name ?? li}`);
    });
    const isControl = combo.every((li) => li === 0);
    const sig = JSON.stringify(combo);
    const values = {
      key: isControl ? "control" : "c" + combo.join(""),
      is_control: isControl,
      factor_levels: combo,
      name: isControl ? "Control (all original)" : names.join(" / "),
      css: css.join("\n\n"),
      js: js.join("\n\n"),
      changes: validateChanges(changes),
    };
    const v = existing.get(sig);
    if (v) await trx("variations").where({ id: v.id }).update(toRow("variations", values));
    else await insert("variations", { ...values, experiment_id: exp.id, weight: 1 }, trx);
    keep.add(sig);
  }
  for (const [sig, v] of existing) if (!keep.has(sig)) await trx("variations").where({ id: v.id }).del();
}

router.put("/experiments/:id/factors", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (exp.type !== "mvt") throw bad("Only multivariate experiments have factors");
  if (exp.status !== "draft") throw bad("Factors can only change while the experiment is a draft");
  const factors = arr(req.body, "factors");
  for (const f of factors) {
    if (!Array.isArray(f?.levels) || f.levels.length < 2) {
      throw bad(`Factor '${f?.name}' needs at least two levels (level 1 = original)`);
    }
  }
  await db.transaction(async (trx) => {
    await update("experiments", exp.id, { factors, updated_at: now() }, trx);
    await regenerateMvt({ ...exp, factors }, trx);
    await audit(req.user, "experiment.factors", "experiment", exp.id, {}, trx);
  });
  await changed(exp);
  res.json(experimentDict(await loadExperiment(exp.id)));
});

// ------------------------------------------------------------------- goals --
function checkGoal(type, selector, eventName) {
  if (!GOAL_TYPES.includes(type)) throw bad(`Goal type must be one of ${JSON.stringify(GOAL_TYPES)}`);
  if (type === "click" && !selector) throw bad("Click goals need a CSS selector (comma-separate to track several elements)");
  if (type === "custom" && !eventName) throw bad("Custom goals need an event name");
}

async function setPrimary(exp, goalId, trx) {
  await trx("goals").where({ experiment_id: exp.id }).update({ is_primary: 0 });
  await trx("goals").where({ id: goalId }).update({ is_primary: 1 });
  await trx("experiments").where({ id: exp.id }).update({ primary_goal_id: goalId });
}

router.post("/experiments/:id/goals", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  const b = req.body || {};
  const type = reqStr(b, "type");
  const selector = str(b, "selector", "").trim();
  const eventName = str(b, "event_name", "").trim();
  checkGoal(type, selector, eventName);
  const isPrimary = !!b.is_primary || !exp.goals.length;
  const id = await db.transaction(async (trx) => {
    const gid = await insert("goals", {
      experiment_id: exp.id, name: reqStr(b, "name"), type, selector, url_rules: validateRules(arr(b, "url_rules")),
      event_name: eventName, threshold: numField(b, "threshold", 0), is_primary: false,
    }, trx);
    if (isPrimary) await setPrimary(exp, gid, trx);
    await audit(req.user, "goal.create", "goal", gid, { experiment: exp.id }, trx);
    return gid;
  });
  await changed(exp);
  res.json(goalDict(await loadGoal(id)));
});

/** Create one click goal per element in one go (multi-element click tracking). */
router.post("/experiments/:id/goals/bulk-click", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  const elements = arr(req.body, "elements");
  const existing = new Set(exp.goals.filter((g) => g.type === "click").map((g) => g.selector));
  const created = await db.transaction(async (trx) => {
    const ids = [];
    for (const el of elements) {
      const sel = String(el?.selector || "").trim();
      if (!sel || existing.has(sel)) continue;
      const name = el.name || "Click: " + String(el.text || sel).slice(0, 60);
      ids.push(await insert("goals", { experiment_id: exp.id, name, type: "click", selector: sel, url_rules: [], is_primary: false }, trx));
      existing.add(sel);
    }
    if (ids.length && !exp.goals.some((g) => g.is_primary)) await setPrimary(exp, ids[0], trx);
    await audit(req.user, "goal.bulk_create", "experiment", exp.id, { count: ids.length }, trx);
    return ids;
  });
  await changed(exp);
  const goals = [];
  for (const id of created) goals.push(goalDict(await loadGoal(id)));
  res.json(goals);
});

router.patch("/goals/:id", requireRole("editor"), async (req, res) => {
  const g = await loadGoal(intParam(req.params.id));
  const exp = await loadExperiment(g.experiment_id);
  const b = req.body || {};
  const data = {};
  for (const k of ["name", "selector", "event_name"]) if (has(b, k) && b[k] !== null) data[k] = str(b, k);
  if (has(b, "threshold") && b.threshold !== null) data.threshold = numField(b, "threshold");
  if (has(b, "url_rules") && b.url_rules !== null) data.url_rules = validateRules(arr(b, "url_rules"));
  const makePrimary = has(b, "is_primary") && !!b.is_primary;
  if (has(b, "is_primary") && b.is_primary !== null && !makePrimary) data.is_primary = false;
  await db.transaction(async (trx) => {
    await update("goals", g.id, data, trx);
    if (makePrimary) await setPrimary(exp, g.id, trx);
    await audit(req.user, "goal.update", "goal", g.id, { fields: [...Object.keys(data), ...(makePrimary ? ["is_primary"] : [])].sort() }, trx);
  });
  await changed(exp);
  res.json(goalDict(await loadGoal(g.id)));
});

router.delete("/goals/:id", requireRole("editor"), async (req, res) => {
  const g = await loadGoal(intParam(req.params.id));
  const exp = await loadExperiment(g.experiment_id);
  if (exp.primary_goal_id === g.id && exp.status === "running") throw bad("Cannot delete the primary goal of a running experiment");
  await db.transaction(async (trx) => {
    await trx("goals").where({ id: g.id }).del();
    if (exp.primary_goal_id === g.id) await trx("experiments").where({ id: exp.id }).update({ primary_goal_id: null });
    await audit(req.user, "goal.delete", "goal", g.id, {}, trx);
  });
  await changed(exp);
  res.json({ ok: true });
});

export default router;
