import { Router } from "express";
import multer from "multer";
import { ai, AIError, ALLOWED_IMAGE_TYPES } from "../ai.js";
import { analyze, clickReport } from "../analysis.js";
import { settings } from "../config.js";
import { db, fromRow, insert, now, update } from "../db.js";
import { bad, HttpError, intParam, notFound } from "../http.js";
import { experimentDict, loadExperiment, loadSite, loadVariation, siteSettings, variationDict } from "../models.js";
import { dedent, extractSection, innerHtml, targetSelector } from "../targeting.js";
import { cleanHtml, fetchHtml, FetchError } from "../pageFetch.js";
import { audit, auth, requireRole } from "../security.js";
import { invalidate } from "../snippet.js";

const router = Router();

function uploads(req, res, next) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: settings.maxUploadBytes, files: 6, fieldSize: 4 * 1024 * 1024 },
  }).array("images", 6);
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(413, `${err.field || "Image"} is larger than ${Math.floor(settings.maxUploadBytes / 1048576)} MB`));
    }
    if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") return next(bad("Upload at most 6 images"));
    return next(bad(err.message));
  });
}

/**
 * Upload a design mockup (and/or notes); Claude writes the variation code.
 * The result is saved as an *unapproved* variation: it cannot go live until a
 * person reviews (and ideally previews) the code and approves it.
 */
// Current HTML of a section on the live page, so it can be edited into a variation.
router.post("/experiments/:id/section-html", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  const site = await loadSite(exp.site_id);
  const b = req.body || {};
  const raw = String(b.target || "").trim() || (exp.variations.find((v) => v.target) || {}).target || "";
  const selector = targetSelector(raw, siteSettings(site).targetAttribute);
  if (!selector) throw bad("Set a Target section first");
  const url = String(b.url || "").trim()
    || (exp.url_rules || []).map((r) => String(r.value || "")).find((v) => v.startsWith("http")) || "";
  if (!url) throw bad("Enter the URL of a page that has this section");
  let page;
  try {
    page = await fetchHtml(url);
  } catch (e) {
    if (e instanceof FetchError) throw bad(`Couldn't load ${url}: ${e.message}`);
    throw e;
  }
  const section = extractSection(page, selector);
  if (!section) throw bad(`Couldn't find ${selector} on ${url}. If the section is rendered by JavaScript, copy it from your browser's inspector instead.`);
  res.json({ selector, url, html: dedent(innerHtml(section)) });
});

router.post("/experiments/:id/ai/generate", requireRole("editor"), uploads, async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  if (exp.type === "mvt") throw bad("For MVT, generate code per factor level from an A/B draft, then paste it into levels");
  const field = (k) => (typeof req.body?.[k] === "string" ? req.body[k] : "");
  const instructions = field("instructions");
  const images = [];
  for (const f of req.files || []) {
    if (!ALLOWED_IMAGE_TYPES.has(f.mimetype)) throw bad(`${f.originalname}: upload PNG, JPEG, WebP or GIF`);
    images.push({ mediaType: f.mimetype, data: f.buffer });
  }
  if (!images.length && !instructions.trim()) throw bad("Upload a design image or describe the change");

  // Resolve the variation being revised first: its target section scopes the page HTML we send.
  let target = null;
  const variationId = field("variation_id");
  if (variationId) {
    target = await loadVariation(intParam(variationId, "variation_id")).catch(() => null);
    if (!target || target.experiment_id !== exp.id) throw notFound("Variation not found");
    if (target.is_control) throw bad("Don't put code on the control — it must stay the original experience");
  }
  const site = await loadSite(exp.site_id);
  const targetRaw = (field("target") || target?.target || "").trim().slice(0, 500);
  const sectionSelector = targetSelector(targetRaw, siteSettings(site).targetAttribute);

  const notices = [];
  let html = field("page_html").trim();
  const targetUrl = field("page_url").trim()
    || (exp.url_rules || []).map((r) => String(r.value || "")).find((v) => v.startsWith("http")) || "";
  if (!html && targetUrl) {
    try {
      html = await fetchHtml(targetUrl);
    } catch (e) {
      if (!(e instanceof FetchError)) throw e;
      notices.push(`Couldn't snapshot ${targetUrl}: ${e.message}. Claude worked without the live HTML.`);
    }
  }
  if (html && sectionSelector) {
    const section = extractSection(html, sectionSelector);
    if (section) html = section;
    else notices.push(`Couldn't find ${sectionSelector} in the page HTML, so Claude saw the whole page. Check the target value.`);
  }
  if (html) {
    const [cleaned, n] = cleanHtml(html);
    html = cleaned;
    notices.push(...n);
  }

  const existingCode = target
    ? (target.code ? { code: target.code, changes: target.changes } : { css: target.css, js: target.js, changes: target.changes, html: target.html })
    : null;

  let out;
  try {
    out = await ai.designToCode({
      images, instructions, pageUrl: targetUrl, pageHtml: html, experimentName: exp.name,
      hypothesis: exp.hypothesis, existingCode, targetSelector: sectionSelector,
    });
  } catch (e) {
    if (e instanceof AIError) throw new HttpError(502, e.message);
    throw e;
  }

  const changes = (out.changes || []).filter((c) => c && c.selector && c.action);
  const values = {
    css: out.css || "", js: out.js || "", changes, description: out.summary || "", ai_generated: true, approved: false,
    target: targetRaw, html: sectionSelector ? out.html || "" : "", code: "",
  };
  const genId = await db.transaction(async (trx) => {
    let varId;
    if (target) {
      varId = target.id;
      await update("variations", varId, values, trx);
    } else {
      const taken = new Set(exp.variations.map((v) => v.key));
      const n = exp.variations.length;
      let key = `ai_${n}`;
      for (let i = n; taken.has(key); i++) key = `ai_${i + 1}`;
      varId = await insert("variations", {
        ...values, experiment_id: exp.id, key, name: field("variation_name") || `AI variation ${n}`,
        weight: exp.variations.length ? Math.max(...exp.variations.map((v) => v.weight)) : 50, factor_levels: [],
      }, trx);
    }
    target = { id: varId };
    const gid = await insert("ai_generations", {
      experiment_id: exp.id, variation_id: varId, instructions, output: out, notices, model: settings.claudeModel,
      created_at: now(),
    }, trx);
    await audit(req.user, "ai.generate", "variation", varId, { experiment: exp.id }, trx);
    return gid;
  });
  invalidate(site.site_key);
  res.json({
    variation: variationDict(await loadVariation(target.id)), generation_id: genId, summary: out.summary ?? null,
    selectors_used: out.selectors_used || [], suggested_goals: out.suggested_goals || [],
    qa_checklist: out.qa_checklist || [], risks: out.risks || [], notices,
  });
});

router.get("/experiments/:id/ai/generations", auth, async (req, res) => {
  const rows = await db("ai_generations").where({ experiment_id: intParam(req.params.id) }).orderBy("id", "desc");
  res.json(rows.map((r) => {
    const g = fromRow("ai_generations", r);
    return { id: g.id, variation_id: g.variation_id, instructions: g.instructions, output: g.output,
      notices: g.notices, model: g.model, created_at: g.created_at };
  }));
});

router.post("/experiments/:id/case-study", requireRole("editor"), async (req, res) => {
  const exp = await loadExperiment(intParam(req.params.id));
  const report = await analyze(exp);
  if (!report.total_visitors) throw bad("No data collected yet — run the experiment first");
  const meta = experimentDict(exp);
  for (const v of meta.variations) { // code is noise for a business reader; keep the description
    v.changes_count = (v.changes || []).length;
    delete v.js;
    delete v.css;
    delete v.html;
    delete v.code;
    delete v.changes;
  }
  const clicks = await clickReport(exp);
  for (const c of clicks.variations) {
    delete c.points;
    c.top_elements = c.top_elements.slice(0, 10);
  }
  const site = await loadSite(exp.site_id);
  const payload = { site: site.name, experiment: meta, results: report, click_tracking: clicks,
    winner_variation_id: exp.winner_variation_id };
  let markdown;
  try {
    markdown = await ai.caseStudy(payload);
  } catch (e) {
    if (e instanceof AIError) throw new HttpError(502, e.message);
    throw e;
  }
  const createdAt = now();
  const id = await insert("case_studies", { experiment_id: exp.id, markdown, model: settings.claudeModel, created_at: createdAt });
  await audit(req.user, "ai.case_study", "experiment", exp.id);
  res.json({ id, markdown, created_at: createdAt, model: settings.claudeModel });
});

router.get("/experiments/:id/case-studies", auth, async (req, res) => {
  const rows = await db("case_studies").where({ experiment_id: intParam(req.params.id) }).orderBy("id", "desc");
  res.json(rows.map((c) => ({ id: c.id, markdown: c.markdown, model: c.model, created_at: c.created_at })));
});

export default router;
