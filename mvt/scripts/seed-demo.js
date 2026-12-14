#!/usr/bin/env node
/**
 * Create a demo site with realistic experiments and simulated traffic.
 *
 *     node scripts/seed-demo.js [siteKey]     # uses LIFTLAB_DATABASE_URL (default ./liftlab.db)
 */
import { pathToFileURL } from "node:url";
import { chooseVariation } from "../src/bucketing.js";
import { close, connect, db, insert, toRow, update } from "../src/db.js";
import { initAdmin } from "../src/app.js";
import { loadExperiment } from "../src/models.js";
import { regenerateMvt } from "../src/routes/experiments.js";
import { rng } from "../src/stats.js";

export const DEMO_KEY = "demo";

const rand = rng(42);
const uniform = (a, b) => a + (b - a) * rand();
const randint = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
function choices(xs, weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < xs.length; i++) if ((r -= weights[i]) < 0) return xs[i];
  return xs[xs.length - 1];
}
function gauss(mu, sigma) {
  const u = 1 - rand();
  return mu + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
const hex16 = () => Math.floor(rand() * 2 ** 32).toString(16).padStart(8, "0") + Math.floor(rand() * 2 ** 32).toString(16).padStart(8, "0");

async function simulate(trx, exp, rates, { days = 16, perDay = 900 } = {}) {
  const weights = exp.variations.map((v) => v.weight);
  const start = Date.now() - days * 86400000;
  await update("experiments", exp.id, { started_at: new Date(start).toISOString() }, trx);
  const assignments = [];
  const conversions = [];
  const events = [];
  let n = 0;
  for (let d = 0; d < days; d++) {
    const count = Math.floor(perDay * uniform(0.8, 1.2));
    for (let i = 0; i < count; i++) {
      n++;
      const vid = `${hex16()}${String(n).padStart(8, "0")}`;
      const idx = chooseVariation(vid, exp.id, weights);
      const v = exp.variations[idx];
      const tsMs = start + d * 86400000 + randint(0, 86399) * 1000;
      const ts = new Date(tsMs).toISOString();
      const device = choices(["desktop", "mobile", "tablet"], [55, 40, 5]);
      const browser = choices(["chrome", "safari", "firefox", "edge"], [60, 25, 8, 7]);
      assignments.push(toRow("assignments", {
        experiment_id: exp.id, variation_id: v.id, visitor_id: vid, first_seen: ts, device, browser, country: "US",
        source: pick(["google.com", "", "facebook.com"]), is_new: rand() < 0.7,
      }));
      events.push(toRow("events", {
        site_id: exp.site_id, ts, type: "exposure", visitor_id: vid, experiment_id: exp.id, variation_id: v.id,
        device, browser, url: "https://acme.example/", props: {},
      }));
      exp.goals.forEach((g, gi) => {
        const base = rates[gi][idx] * (device === "mobile" ? 0.85 : 1);
        if (rand() < base) {
          const revenue = g.type === "revenue" ? Math.round(uniform(40, 160) * 100) / 100 : 0;
          conversions.push(toRow("conversions", {
            experiment_id: exp.id, variation_id: v.id, goal_id: g.id, visitor_id: vid,
            first_at: new Date(tsMs + randint(1, 60) * 60000).toISOString(), count: 1, revenue,
          }));
          if (g.type === "click") {
            events.push(toRow("events", {
              site_id: exp.site_id, ts, type: "click", visitor_id: vid, selector: g.selector, element_text: g.name,
              x: gauss(0.5, 0.05), y: gauss(330, 20), props: { exps: { [exp.id]: v.id } },
            }));
          }
        }
      });
    }
  }
  await trx.batchInsert("assignments", assignments, 500);
  await trx.batchInsert("conversions", conversions, 500);
  await trx.batchInsert("events", events, 400);
}

export async function seed(siteKey = DEMO_KEY) {
  await initAdmin();
  if (await db("sites").where({ site_key: siteKey }).first()) {
    console.log(`Demo site already exists (key ${siteKey}) — skipping seed`);
    return siteKey;
  }
  const now = new Date().toISOString();
  await db.transaction(async (trx) => {
    // No domain lock, so the demo also works through a tunnel or on a temporary host.
    const siteId = await insert("sites", {
      name: "Y'Allstate (demo)", site_key: siteKey, domains: [], active: true, settings: { clickTracking: true }, created_at: now,
    }, trx);
    const base = { site_id: siteId, status: "running", created_at: now, updated_at: now, audience: {}, factors: [] };

    // 1) A/B/n test with a clear winner
    const abId = await insert("experiments", {
      ...base, name: "Homepage hero: savings-led headline", type: "ab",
      hypothesis: "Because session recordings show visitors skim past a generic headline, a concrete savings-led " +
        "headline and a bolder CTA will increase quote starts.",
      url_rules: [{ type: "contains", value: "/demo/", include: true }, { type: "contains", value: "pricing", include: false }],
      settings: { stats_engine: "sequential", mde: 0.1 },
    }, trx);
    const hero = "YAllstateHero-7b2e9d41"; // the hero's data-compid on demo/index.html
    const headline = { selector: "#headline", action: "text", name: "", value: "see how much you could save in 5 minutes" };
    for (const v of [
      { key: "control", name: "Control (original)", is_control: true, weight: 34, changes: [] },
      { key: "b", name: "B: Savings headline", weight: 33, target: hero, changes: [headline] },
      { key: "c", name: "C: Savings + bold green CTA", weight: 33, target: hero,
        css: "#signup{background:#0b6b3a!important;color:#fff!important;font-size:19px;padding:15px 34px}",
        changes: [headline, { selector: "#signup", action: "text", name: "", value: "see my price" }] },
    ]) await insert("variations", { ...v, experiment_id: abId, factor_levels: [] }, trx);
    const g1 = await insert("goals", { experiment_id: abId, name: "Clicked get a quote", type: "click", selector: "#signup", is_primary: true, url_rules: [] }, trx);
    await insert("goals", { experiment_id: abId, name: "Clicked insurance & more", type: "click", selector: "nav a.pricing", url_rules: [] }, trx);
    await insert("goals", { experiment_id: abId, name: "Purchase revenue", type: "revenue", event_name: "purchase", url_rules: [] }, trx);
    await update("experiments", abId, { primary_goal_id: g1 }, trx);
    await simulate(trx, await loadExperiment(abId, trx), [[0.08, 0.088, 0.101], [0.05, 0.048, 0.047], [0.02, 0.021, 0.024]]);

    // 2) Multivariate test
    const mvtId = await insert("experiments", {
      ...base, name: "Coverage plans MVT: headline × CTA × social proof", type: "mvt",
      hypothesis: "Testing three page elements together reveals which drives plan selection and whether they interact.",
      url_rules: [{ type: "contains", value: "/pricing", include: true }], settings: {},
      factors: [
        { name: "Headline", levels: [{ name: "Original" }, { name: "Value-led", js: "ll.waitFor('h1', e => e.textContent = 'coverage that pays for itself');" }] },
        { name: "CTA", levels: [{ name: "Original" }, { name: "Green", css: ".cta{background:#0b6b3a!important;color:#fff!important}" }] },
        { name: "Social proof", levels: [{ name: "None" }, { name: "Logos bar", js: "ll.waitFor('.hero', e => e.insertAdjacentHTML('beforeend', '<p class=ll-logos>Trusted by 12 million neighbors</p>'));" }] },
      ],
    }, trx);
    await regenerateMvt(await loadExperiment(mvtId, trx), trx);
    const gm = await insert("goals", { experiment_id: mvtId, name: "Selected a plan", type: "click", selector: ".plan .cta", is_primary: true, url_rules: [] }, trx);
    await update("experiments", mvtId, { primary_goal_id: gm }, trx);
    const mvt = await loadExperiment(mvtId, trx);
    const rates = mvt.variations.map((v) => {
      const [h, c, s] = v.factor_levels;
      return 0.05 * (1 + 0.04 * h) * (1 + 0.01 * c) * (1 + 0.12 * s);
    });
    await simulate(trx, mvt, [rates], { days: 21, perDay: 1400 });

    // 3) Draft split-URL test
    const splitId = await insert("experiments", {
      ...base, status: "draft", name: "Long-form vs short-form landing page", type: "split_url",
      hypothesis: "A shorter page reduces friction for paid-search visitors.", settings: {},
      url_rules: [{ type: "simple", value: "https://acme.example/lp", include: true }],
      audience: { query: [{ key: "utm_medium", value: "cpc" }] },
    }, trx);
    await insert("variations", { experiment_id: splitId, key: "control", name: "Long-form (original)", is_control: true, weight: 50, changes: [], factor_levels: [] }, trx);
    await insert("variations", { experiment_id: splitId, key: "short", name: "Short-form", weight: 50, redirect_url: "https://acme.example/lp-short", changes: [], factor_levels: [] }, trx);
  });
  console.log(`Seeded site 'Y\'Allstate (demo)' with key ${siteKey}`);
  return siteKey;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await connect();
  await seed(process.argv[2] || DEMO_KEY);
  await close();
}
