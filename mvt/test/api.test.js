import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { setup } from "./helpers.js";
import { chooseVariation } from "../src/bucketing.js";
import { rng } from "../src/stats.js";
import { ai } from "../src/ai.js";
import { ingest } from "../src/routes/public.js";
import { siteByKey } from "../src/models.js";

let client;
let teardown;
const original = { ...ai };

beforeEach(async () => {
  ({ client, teardown } = await setup());
});
afterEach(async () => {
  Object.assign(ai, original);
  await teardown();
});

async function setupExperiment(type = "ab") {
  const site = (await client.post("/api/sites", { name: "Acme", domains: ["https://www.acme.test/"] })).json;
  assert.deepEqual(site.domains, ["acme.test"]);
  const exp = (await client.post(`/api/sites/${site.id}/experiments`, {
    name: "Hero test", type, hypothesis: "Clearer CTA lifts signups",
    url_rules: [{ type: "contains", value: "acme.test/" }],
  })).json;
  return { site, exp };
}

test("end to end: launch, track, analyse, export", async () => {
  const { site, exp } = await setupExperiment();
  assert.deepEqual(exp.variations.map((v) => v.key), ["control", "b"]);
  const b = exp.variations[1];
  await client.patch(`/api/variations/${b.id}`, {
    css: ".hero{color:red}", changes: [{ selector: "h1", action: "text", value: "New headline" }],
  });

  // Cannot launch without goals
  let r = await client.post(`/api/experiments/${exp.id}/start`);
  assert.equal(r.status, 400);
  assert.match(r.json.detail.toLowerCase(), /goal/);

  // Multiple click goals at once (e.g. from the element picker)
  const goals = (await client.post(`/api/experiments/${exp.id}/goals/bulk-click`, {
    elements: [{ selector: "#signup", text: "Sign up" }, { selector: ".nav a.pricing", text: "Pricing" }],
  })).json;
  assert.equal(goals.length, 2);
  assert.ok(goals[0].is_primary);
  const rev = (await client.post(`/api/experiments/${exp.id}/goals`, { name: "Revenue", type: "revenue", event_name: "purchase" })).json;

  const started = (await client.post(`/api/experiments/${exp.id}/start`)).json;
  assert.equal(started.status, "running");
  assert.ok(started.warning); // site not active yet

  // Inactive site ships no experiments: the client's normal site is the control.
  let js = (await client.get(`/s/${site.site_key}.js`)).text;
  assert.ok(js.includes('"experiments":[]'));

  await client.post(`/api/sites/${site.id}/activate`, { active: true });
  js = (await client.get(`/s/${site.site_key}.js`)).text;
  assert.ok(js.includes("Hero test") && !js.includes("/*__LIFTLAB_CONFIG__*/"));

  // Simulate traffic: variation B converts better.
  const rand = rng(1);
  const hex = () => Array.from({ length: 4 }, () => Math.floor(rand() * 2 ** 32).toString(16).padStart(8, "0")).join("");
  const headers = { Origin: "https://www.acme.test", "User-Agent": "Mozilla/5.0 Chrome/120", "content-type": "text/plain" };
  const ctrlId = exp.variations[0].id;
  for (let i = 0; i < 3000; i++) {
    const vid = hex();
    const idx = chooseVariation(vid, exp.id, [50, 50]);
    const varId = [ctrlId, b.id][idx];
    const events = [
      { type: "exposure", e: exp.id, v: varId },
      { type: "click", sel: "#signup", text: "Sign up", x: 0.5, y: 300, exps: { [exp.id]: varId } },
    ];
    if (rand() < (idx === 0 ? 0.1 : 0.16)) {
      events.push({ type: "goal", e: exp.id, g: goals[0].id });
      events.push({ type: "goal", e: exp.id, g: rev.id, value: 50.0 });
    }
    r = await client.request("POST", `/t/${site.site_key}`, {
      headers, body: JSON.stringify({ vid, sid: "s" + vid.slice(0, 10), device: "desktop", browser: "chrome", isNew: true, events }),
    });
    assert.equal(r.status, 204);
  }

  // A conversion without prior exposure is not attributed
  await client.request("POST", `/t/${site.site_key}`, {
    headers, body: JSON.stringify({ vid: "neverexposed1", events: [{ type: "goal", e: exp.id, g: goals[0].id }] }),
  });
  // Bots are dropped
  await client.request("POST", `/t/${site.site_key}`, {
    headers: { ...headers, "User-Agent": "Googlebot/2.1" },
    body: JSON.stringify({ vid: "botvisitor01", events: [{ type: "exposure", e: exp.id, v: ctrlId }] }),
  });
  // Events from a domain that is not on the site's allow-list are dropped
  await client.request("POST", `/t/${site.site_key}`, {
    headers: { ...headers, Origin: "https://evil.example" },
    body: JSON.stringify({ vid: "othersite0001", events: [{ type: "exposure", e: exp.id, v: ctrlId }] }),
  });

  const res = (await client.get(`/api/experiments/${exp.id}/results`)).json;
  assert.equal(res.total_visitors, 3000);
  const primary = res.goals.find((g) => g.goal_id === goals[0].id);
  const [ctrl, variant] = primary.variations;
  assert.ok(ctrl.is_control && variant.lift > 0.3, String(variant.lift));
  assert.ok(variant.significant && variant.p_value < 0.01);
  assert.equal(res.srm.mismatch, false);
  const revenue = res.goals.find((g) => g.goal_id === rev.id);
  assert.ok(revenue.variations[1].revenue.p_value < 0.05);
  // Too early to call (min runtime 7 days) -> trending winner
  assert.equal(res.recommendation.status, "trending_winner");
  assert.ok(res.timeseries.series[0].points.length);
  assert.deepEqual(res.segments.device.map((s) => s.segment), ["desktop"]);

  const clicks = (await client.get(`/api/experiments/${exp.id}/clicks`)).json;
  assert.equal(clicks.variations[0].top_elements[0].selector, "#signup");

  // Raw data export
  const csv = (await client.get(`/api/export/events?site_id=${site.id}&type=goal&format=csv`)).text;
  assert.ok(csv.split("\r\n")[0].startsWith("id,ts,type"));
  assert.ok(csv.trim().split("\r\n").length > 300);
  const nd = (await client.get(`/api/experiments/${exp.id}/export/assignments?format=ndjson`)).text;
  assert.equal(nd.trim().split("\n").length, 3000);
  const summary = (await client.get(`/api/experiments/${exp.id}/export/summary?format=csv`)).text;
  assert.ok(summary.includes("Revenue"));
  const events = (await client.get(`/api/experiments/${exp.id}/export/events?format=json`)).json;
  assert.ok(Array.isArray(events) && events.length > 3000);

  // API key access for programmatic pulls
  const key = (await client.post("/api/keys", { name: "warehouse" })).json.key;
  client.clearCookies();
  r = await client.get(`/api/experiments/${exp.id}/export/conversions?format=json`, { headers: { Authorization: `Bearer ${key}` } });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json) && r.json.length > 300);
});

test("preview link and invalid tokens", async () => {
  const { site, exp } = await setupExperiment();
  await client.post(`/api/sites/${site.id}/activate`, { active: true });
  const link = (await client.post(`/api/experiments/${exp.id}/preview`, { variation_key: "b", url: "https://acme.test/pricing" })).json;
  assert.ok(link.url.includes("ll_preview="));
  const token = /ll_preview=([^&#]+)/.exec(link.url)[1];
  const js = (await client.get(`/s/${site.site_key}.js?preview=${token}`)).text;
  assert.ok(js.includes(`"preview":{"experimentId":${exp.id},"variationKey":"b"}`)); // draft visible in preview
  assert.ok((await client.get(`/s/${site.site_key}.js?preview=bogus.b.1.x`)).text.includes("expired"));
});

test("MVT full factorial", async () => {
  const { exp } = await setupExperiment("mvt");
  assert.equal(exp.variations.length, 4);
  const r = (await client.put(`/api/experiments/${exp.id}/factors`, {
    factors: [
      { name: "Headline", levels: [{ name: "Original" }, { name: "Benefit", css: "h1{color:blue}" }, { name: "Urgency" }] },
      { name: "CTA", levels: [{ name: "Original" }, { name: "Green", css: ".cta{background:green}" }] },
    ],
  })).json;
  assert.equal(r.variations.length, 6);
  const ctrl = r.variations.filter((v) => v.is_control);
  assert.equal(ctrl.length, 1);
  assert.deepEqual(ctrl[0].factor_levels, [0, 0]);
  const combo = r.variations.find((v) => JSON.stringify(v.factor_levels) === "[1,1]");
  assert.ok(combo.css.includes("h1{color:blue}") && combo.css.includes(".cta{background:green}"));
  const res = (await client.get(`/api/experiments/${exp.id}/results`)).json;
  assert.equal(res.recommendation.status, "no_goal");
  const tooMany = await client.put(`/api/experiments/${exp.id}/factors`, {
    factors: Array.from({ length: 7 }, (_, i) => ({ name: `F${i}`, levels: [{ name: "a" }, { name: "b" }] })),
  });
  assert.equal(tooMany.status, 400);
});

test("AI-generated variations require approval", async () => {
  const { exp } = await setupExperiment();
  const fake = {
    summary: "Bigger CTA", css: ".ll-v .cta{font-size:20px}", js: "document.documentElement.classList.add('ll-v');",
    changes: [{ selector: "h1", action: "text", name: "", value: "Ship faster" }],
    selectors_used: ["h1", ".cta"], suggested_goals: [], qa_checklist: ["Check mobile"], risks: [],
  };
  let captured = null;
  ai.designToCode = async (args) => {
    captured = args;
    return fake;
  };
  const form = new FormData();
  form.append("instructions", "Make the CTA bigger");
  form.append("page_html", "<h1>Hi</h1><a class='cta'>Go</a>");
  form.append("images", new Blob([Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(100, 48)])], { type: "image/png" }), "design.png");
  let r = await client.request("POST", `/api/experiments/${exp.id}/ai/generate`, { body: form });
  assert.equal(r.status, 200, r.text);
  const variation = r.json.variation;
  assert.ok(variation.ai_generated && !variation.approved);
  assert.equal(captured.images[0].mediaType, "image/png");
  assert.ok(captured.pageHtml.includes("<h1>Hi</h1>"));

  const bad = new FormData();
  bad.append("images", new Blob(["x"], { type: "text/plain" }), "notes.txt");
  assert.equal((await client.request("POST", `/api/experiments/${exp.id}/ai/generate`, { body: bad })).status, 400);

  await client.post(`/api/experiments/${exp.id}/goals`, { name: "CTA", type: "click", selector: ".cta" });
  r = await client.post(`/api/experiments/${exp.id}/start`);
  assert.equal(r.status, 400);
  assert.match(r.json.detail.toLowerCase(), /approve/);
  await client.post(`/api/variations/${variation.id}/approve`);
  assert.equal((await client.post(`/api/experiments/${exp.id}/start`)).status, 200);
});

test("Claude errors surface as 502 with a clear message", async () => {
  const { exp } = await setupExperiment();
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const form = new FormData();
  form.append("instructions", "Make it green");
  form.append("page_html", "<h1>x</h1>");
  const r = await client.request("POST", `/api/experiments/${exp.id}/ai/generate`, { body: form });
  if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  if (saved === undefined && !process.env.ANTHROPIC_AUTH_TOKEN) {
    assert.equal(r.status, 502);
    assert.match(r.json.detail, /not configured/);
  }
});

test("case study", async () => {
  const { site, exp } = await setupExperiment();
  const g = (await client.post(`/api/experiments/${exp.id}/goals`, { name: "Signup", type: "click", selector: "#s" })).json;
  await client.post(`/api/experiments/${exp.id}/start`);
  await client.post(`/api/sites/${site.id}/activate`, { active: true });
  assert.equal((await client.post(`/api/experiments/${exp.id}/case-study`)).status, 400);
  const s = await siteByKey(site.site_key);
  for (let i = 0; i < 200; i++) {
    const v = exp.variations[i % 2].id;
    const ev = [{ type: "exposure", e: exp.id, v }];
    if (i % 5 === 0) ev.push({ type: "goal", e: exp.id, g: g.id });
    await ingest(s, { vid: `visitor${String(i).padStart(4, "0")}`, events: ev });
  }
  let seen = null;
  ai.caseStudy = async (payload) => {
    seen = payload;
    return "# Case study\n\nResult.";
  };
  const r = (await client.post(`/api/experiments/${exp.id}/case-study`)).json;
  assert.ok(r.markdown.startsWith("# Case study"));
  assert.equal(seen.results.total_visitors, 200);
  assert.ok(!("js" in seen.experiment.variations[0]));
  assert.equal((await client.get(`/api/experiments/${exp.id}/case-studies`)).json.length, 1);
});

test("auth and CSRF", async () => {
  const r = await client.post("/api/sites", { name: "x" }, { headers: { "X-LiftLab": "" } });
  assert.equal(r.status, 403);
  client.clearCookies();
  assert.equal((await client.get("/api/sites")).status, 401);
});

test("roles: viewers cannot write", async () => {
  await client.post("/api/users", { email: "viewer@test.local", password: "viewer-password-1", role: "viewer" });
  client.clearCookies();
  await client.post("/api/auth/login", { email: "viewer@test.local", password: "viewer-password-1" });
  assert.equal((await client.get("/api/sites")).status, 200);
  assert.equal((await client.post("/api/sites", { name: "x" })).status, 403);
});

test("calculators", async () => {
  const plan = (await client.post("/api/tools/sample-size", { baseline_rate: 0.03, mde: 0.15, daily_visitors: 4000, variations: 3 })).json;
  assert.ok(plan.per_variant > 0 && plan.comparisons === 2 && plan.mde_by_duration.length === 4);
  const sig = (await client.post("/api/tools/significance", {
    control_visitors: 10000, control_conversions: 300, variant_visitors: 10000, variant_conversions: 360,
  })).json;
  assert.ok(sig.p_value > 0 && sig.p_value < 0.05 && sig.significant);
});

test("element picker round trip", async () => {
  const { site } = await setupExperiment();
  const p = (await client.post(`/api/sites/${site.id}/picker`, { url: "https://acme.test/#top" })).json;
  assert.equal(p.open_url, `https://acme.test/#ll_pick=${p.token}`);
  const r = await client.request("POST", `/p/${p.token}`, { body: JSON.stringify({ selector: "#signup", text: "Sign up", tag: "a" }) });
  assert.equal(r.status, 204);
  assert.equal((await client.get(`/api/picker/${p.token}`)).json.selections[0].selector, "#signup");
});

test("section targeting: per-variation target, shared fallback, AI sees only the section", async () => {
  const { site, exp } = await setupExperiment();
  const [control, b] = exp.variations;
  const r = await client.patch(`/api/variations/${b.id}`, { target: "  AllstateSnippet-a39867e0  ", css: "h1{color:red}" });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.target, "AllstateSnippet-a39867e0");

  await client.post(`/api/experiments/${exp.id}/goals`, { name: "CTA", type: "click", selector: ".cta" });
  await client.post(`/api/experiments/${exp.id}/start`);
  await client.post(`/api/sites/${site.id}/activate`, { active: true });
  let js = (await client.get(`/s/${site.site_key}.js`)).text;
  const sel = JSON.stringify('[data-compid="AllstateSnippet-a39867e0"]');
  // Both arms are gated on the same section; control falls back to the shared target.
  assert.equal(js.split(`"target":${sel}`).length - 1, 2, "control and B both carry the section selector");

  // Sites can use a different attribute.
  await client.patch(`/api/sites/${site.id}`, { settings: { targetAttribute: "data-section" } });
  js = (await client.get(`/s/${site.site_key}.js`)).text;
  assert.ok(js.includes(JSON.stringify('[data-section="AllstateSnippet-a39867e0"]')));
  assert.equal(control.target, "");

  // Claude gets only the section's HTML.
  let captured = null;
  ai.designToCode = async (args) => {
    captured = args;
    return { summary: "x", css: "", js: "", changes: [], selectors_used: [], suggested_goals: [], qa_checklist: [], risks: [] };
  };
  const form = new FormData();
  form.append("instructions", "Make it pop");
  form.append("page_html", '<div data-section="nav">menu</div><div data-section="AllstateSnippet-a39867e0"><h1>Hi</h1></div><footer>f</footer>');
  form.append("variation_id", String(b.id));
  const g = await client.request("POST", `/api/experiments/${exp.id}/ai/generate`, { body: form });
  assert.equal(g.status, 200, g.text);
  assert.equal(captured.pageHtml, '<div data-section="AllstateSnippet-a39867e0"><h1>Hi</h1></div>');
  assert.equal(captured.targetSelector, '[data-section="AllstateSnippet-a39867e0"]');
});

test("one code block: saved exactly as typed, ships in the payload, markup needs a target", async () => {
  const { site, exp } = await setupExperiment();
  const b = exp.variations[1];
  const code = `<!-- hero test -->
<section class="hero big" data-compid="hero-1">
  <h2>New hero</h2>
  <button id="go">Go</button>
</section>
<style media="(min-width: 600px)">h2 { color: red; }</style>
<script src="https://cdn.example.test/lib.js"></script>
<script>
  // <script>-looking text in comments and strings must survive: '<style>b{}</style>'
  ll.find("#go").onclick = () => ll.track("go");
</script>`;
  let r = await client.patch(`/api/variations/${b.id}`, { code });
  assert.equal(r.status, 400, "markup still needs a target section");
  r = await client.patch(`/api/variations/${b.id}`, { target: "hero-1", code });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.code, code, "nothing is stripped or reordered");
  assert.equal(r.json.html + r.json.css + r.json.js, "", "replaces older separate fields");
  await client.post(`/api/experiments/${exp.id}/goals`, { name: "CTA", type: "click", selector: ".cta" });
  await client.post(`/api/experiments/${exp.id}/start`);
  await client.post(`/api/sites/${site.id}/activate`, { active: true });
  const js = (await client.get(`/s/${site.site_key}.js`)).text;
  assert.ok(js.includes("hero test"), "code ships to the snippet");
  // Style/script only (comments don't count as markup): no target needed.
  r = await client.patch(`/api/variations/${b.id}`, { target: "", code: "<style>p{}</style><!-- <p>x</p> -->" });
  assert.equal(r.status, 200, r.text);
});

test("section HTML: needs a target, ships in the payload, loads from the live page", async () => {
  const { site, exp } = await setupExperiment();
  const b = exp.variations[1];
  let r = await client.patch(`/api/variations/${b.id}`, { html: "<h2>New hero</h2>" });
  assert.equal(r.status, 400);
  assert.match(r.json.detail, /Target section/);
  r = await client.patch(`/api/variations/${b.id}`, { target: "hero-1", html: "<h2>New hero</h2>" });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.html, "<h2>New hero</h2>");

  await client.post(`/api/experiments/${exp.id}/goals`, { name: "CTA", type: "click", selector: ".cta" });
  await client.post(`/api/experiments/${exp.id}/start`);
  await client.post(`/api/sites/${site.id}/activate`, { active: true });
  const js = (await client.get(`/s/${site.site_key}.js`)).text;
  assert.ok(js.includes('"html":"\\u003ch2>New hero\\u003c/h2>"'), "HTML ships (with < escaped)");
  assert.equal(js.split('"html":""').length - 1, 1, "control ships no HTML");

  // Load the section's current markup from a page.
  const http = await import("node:http");
  const { settings } = await import("../src/config.js");
  const page = http.createServer((_q, s) => s.end('<main><div data-compid="nav">n</div><div data-compid="hero-1" style="opacity:1">\n<h1>Old hero</h1>\n</div></main>'));
  await new Promise((ok) => page.listen(0, "127.0.0.1", ok));
  const prev = settings.allowPrivateFetch;
  settings.allowPrivateFetch = true;
  try {
    const url = `http://127.0.0.1:${page.address().port}/`;
    r = await client.post(`/api/experiments/${exp.id}/section-html`, { url });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.html, "<h1>Old hero</h1>");
    assert.equal(r.json.selector, '[data-compid="hero-1"]');
    r = await client.post(`/api/experiments/${exp.id}/section-html`, { url, target: "missing" });
    assert.equal(r.status, 400);
    assert.match(r.json.detail, /Couldn't find/);
  } finally {
    settings.allowPrivateFetch = prev;
    page.close();
  }
});

test("journeys: next steps, funnel across domains, exits, CRM events and export", async () => {
  const { site, exp } = await setupExperiment();
  const [control, b] = exp.variations;
  const revenueGoal = (await client.post(`/api/experiments/${exp.id}/goals`, { name: "Deal won", type: "custom", event_name: "deal_won" })).json;
  await client.post(`/api/experiments/${exp.id}/goals`, { name: "CTA", type: "click", selector: ".cta" });
  let r = await client.patch(`/api/experiments/${exp.id}`, { settings: { funnel: [
    { name: "Quote form", type: "url", value: "/quote" },
    { name: "", type: "event", value: "quote_submitted" },
    { name: "Deal won", type: "event", value: "deal_won" },
    { name: "junk", type: "nope", value: "" },
  ] } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.settings.funnel.length, 3);
  assert.equal(r.json.settings.funnel[1].name, "quote_submitted");
  await client.post(`/api/experiments/${exp.id}/start`);
  await client.post(`/api/sites/${site.id}/activate`, { active: true });
  const s = await siteByKey(site.site_key);

  const home = "https://www.acme.test/";
  // Control visitor: reload, pricing, then the quote site on another domain, submits.
  await ingest(s, { vid: "visitorA001", events: [
    { type: "pageview", url: home, exps: {} },
    { type: "exposure", e: exp.id, v: control.id, url: home },
    { type: "pageview", url: home + "?x=1", exps: { [exp.id]: control.id } },
    { type: "pageview", url: "https://www.acme.test/pricing", exps: { [exp.id]: control.id } },
    { type: "pageview", url: "https://quote.acme-insure.test/quote", exps: { [exp.id]: control.id } },
    { type: "custom", name: "quote_submitted", exps: { [exp.id]: control.id } },
  ] });
  // Variant visitor: leaves for another site (query string must not be stored).
  await ingest(s, { vid: "visitorB001", events: [
    { type: "exposure", e: exp.id, v: b.id, url: home },
    { type: "exit", dest: "https://partner.example/offer?email=a@b.c", text: "Partner", exps: { [exp.id]: b.id } },
  ] });
  // Variant visitor who goes straight to the quote site and later closes (via the CRM).
  await ingest(s, { vid: "visitorB002", events: [
    { type: "exposure", e: exp.id, v: b.id, url: home },
    { type: "pageview", url: "https://quote.acme-insure.test/quote", exps: { [exp.id]: b.id } },
    { type: "custom", name: "quote_submitted", exps: { [exp.id]: b.id } },
  ] });
  // QA traffic is ignored.
  await ingest(s, { vid: "visitorQA01", qa: true, events: [{ type: "exposure", e: exp.id, v: b.id, url: home }] }, { qa: true });

  // The CRM reports the sale with an API key.
  const key = (await client.post("/api/keys", { name: "crm" })).json.key;
  const anon = new (client.constructor)(client.base);
  r = await anon.post(`/api/sites/${site.id}/events`, { visitor_id: "visitorB002", name: "deal_won", value: 1044 },
    { headers: { authorization: `Bearer ${key}` } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.results[0].conversions, 1);
  assert.equal((await anon.post(`/api/sites/${site.id}/events`, { visitor_id: "x", name: "deal_won" },
    { headers: { authorization: `Bearer ${key}` } })).status, 400);
  const results = (await client.get(`/api/experiments/${exp.id}/results`)).json;
  const won = results.goals.find((g) => g.goal_id === revenueGoal.id);
  assert.equal(won.variations.find((v) => v.variation_id === b.id).conversions, 1);

  const j = (await client.get(`/api/experiments/${exp.id}/journey`)).json;
  assert.equal(j.main_host, "acme.test");
  const sum = Object.fromEntries(j.summary.map((x) => [x.variation_id, x]));
  assert.equal(sum[control.id].exposed, 1);
  assert.equal(sum[control.id].continued, 1);
  assert.equal(sum[control.id].pages_per_visitor, 2); // reload of the tested page doesn't count
  assert.equal(sum[b.id].exposed, 2);
  assert.equal(sum[b.id].exited, 1);
  const next = Object.fromEntries(j.next_steps.map((x) => [x.key, x]));
  assert.ok(next["/pricing"], JSON.stringify(j.next_steps));
  assert.ok(next["quote.acme-insure.test/quote"]);
  assert.ok(next["↗ partner.example"]);
  assert.ok(j.paths.some((p) => p.key === "/pricing → quote.acme-insure.test/quote → (end)"), JSON.stringify(j.paths));
  assert.ok(j.domains.some((d) => d.key === "quote.acme-insure.test"));
  const [quoteStep, submitted, dealWon] = j.funnel;
  const cell = (step, vid) => step.variations.find((c) => c.variation_id === vid);
  assert.equal(cell(quoteStep, control.id).reached, 1);
  assert.equal(cell(quoteStep, b.id).reached, 1);
  assert.equal(cell(submitted, b.id).rate, 0.5);
  assert.equal(cell(dealWon, b.id).reached, 1);
  assert.equal(cell(dealWon, control.id).reached, 0);
  assert.ok("p_value" in cell(submitted, b.id));
  // Step to step: everyone who reached the quote form submitted, in both arms -> no step lift.
  assert.equal(cell(submitted, b.id).step_rate, 1);
  assert.equal(cell(submitted, b.id).step_lift, 0);
  assert.ok(Array.isArray(cell(submitted, b.id).step_lift_ci) && "step_significant" in cell(submitted, b.id));

  // Raw exit rows keep no query string; the journeys export lists steps after exposure only.
  const exitRow = await (await import("../src/db.js")).db("events").where({ type: "exit" }).first();
  assert.equal(exitRow.selector, "https://partner.example/offer");
  const csv = (await client.get(`/api/experiments/${exp.id}/export/journeys?format=csv`)).text;
  const lines = csv.trim().split(/\r?\n/);
  assert.ok(lines[0].startsWith("visitor_id,variation_id,variation_key,step"));
  assert.ok(!lines.some((l) => l.startsWith("visitorQA01")));
  assert.equal(lines.filter((l) => l.startsWith("visitorA001")).length, 5); // exposure + 3 pages + custom
});
