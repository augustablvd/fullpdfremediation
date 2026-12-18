/* LiftLab dashboard — vanilla JS single-page app over the JSON API. */
"use strict";

// ---------------------------------------------------------------- helpers --
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const main = $("#main");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (x, d = 2) => (x == null || isNaN(x) ? "—" : (x * 100).toFixed(d) + "%");
const signedPct = (x, d = 1) => (x == null || isNaN(x) ? "—" : (x > 0 ? "+" : "") + (x * 100).toFixed(d) + "%");
const num = (x) => (x == null ? "—" : Number(x).toLocaleString());
const money = (x) => (x == null ? "—" : Number(x).toLocaleString(undefined, { style: "currency", currency: "USD" }));
const fmtDate = (s) => (s ? new Date(s).toLocaleString() : "—");
const charts = [];

function toast(msg, isError = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "show" + (isError ? " error" : "");
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = ""), isError ? 6000 : 2800);
}

async function api(method, path, body, isForm = false) {
  const opts = { method, headers: { "X-LiftLab": "1" }, credentials: "same-origin" };
  if (body !== undefined) {
    if (isForm) opts.body = body;
    else { opts.body = JSON.stringify(body); opts.headers["Content-Type"] = "application/json"; }
  }
  const r = await fetch(path, opts);
  if (r.status === 401 && !path.startsWith("/api/auth/login")) { state.user = null; renderLogin(); throw new Error("Please sign in"); }
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    let msg = (data && data.detail) || r.statusText;
    if (Array.isArray(msg)) msg = msg.map((d) => d.msg + " (" + (d.loc || []).join(".") + ")").join("; ");
    throw new Error(msg);
  }
  return data;
}
const GET = (p) => api("GET", p);
const POST = (p, b) => api("POST", p, b ?? {});
const PATCH = (p, b) => api("PATCH", p, b);
const PUT = (p, b) => api("PUT", p, b);
const DEL = (p) => api("DELETE", p);

async function guarded(btn, fn) {
  const label = btn ? btn.innerHTML : "";
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ' + label; }
  try { return await fn(); }
  catch (e) { toast(e.message, true); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = label; } }
}

function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") {
      if (el.dataset.group) { (out[el.name] = out[el.name] || []); if (el.checked) out[el.name].push(el.value); }
      else out[el.name] = el.checked;
    } else if (el.type === "number") out[el.name] = el.value === "" ? null : Number(el.value);
    else out[el.name] = el.value;
  }
  return out;
}

function modal(html, onMount) {
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k); } });
  onMount && onMount($(".modal", bg), close);
  return close;
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast("Copied to clipboard"), () => toast("Copy failed", true));
}

function download(filename, text, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const statusBadge = (s) => `<span class="badge ${esc(s)}">${esc(s)}</span>`;
const TYPE_LABEL = { ab: "A/B test", mvt: "Multivariate", split_url: "Split URL" };
const GOAL_LABEL = { click: "Click", pageview: "Page view", form_submit: "Form submit", custom: "Custom event", revenue: "Revenue", scroll_depth: "Scroll depth", time_on_page: "Time on page", engagement: "Engagement (any click)" };

// ------------------------------------------------------------------ state --
const state = { user: null };

// ----------------------------------------------------------------- router --
const routes = [
  [/^#\/sites$/, viewSites],
  [/^#\/sites\/(\d+)(?:\/(\w+))?$/, viewSite],
  [/^#\/experiments\/(\d+)(?:\/(\w+))?$/, viewExperiment],
  [/^#\/tools$/, viewTools],
  [/^#\/admin$/, viewAdmin],
];

let routeSeq = 0;
/** Navigate to a hash, rendering exactly once (hashchange won't fire if it's already there). */
function go(hash) {
  if (location.hash === hash) route(); else location.hash = hash;
}

async function route() {
  const seq = ++routeSeq;
  if (!state.user) {
    try { state.user = await GET("/api/auth/me"); } catch { return renderLogin(); }
  }
  renderChrome();
  charts.splice(0).forEach((c) => c.destroy());
  const hash = location.hash || "#/sites";
  $$("#nav a").forEach((a) => a.classList.toggle("active", hash.startsWith(a.getAttribute("href"))));
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) {
      main.innerHTML = '<div class="loading">Loading…</div>';
      try { await fn(...m.slice(1)); } catch (e) {
        // A newer navigation replaced this page mid-render: its errors are moot.
        if (seq !== routeSeq) return;
        main.innerHTML = `<div class="card"><b>Error:</b> ${esc(e.message)}</div>`;
      }
      return;
    }
  }
  location.hash = "#/sites";
}
window.addEventListener("hashchange", route);

function renderChrome() {
  $("#nav").hidden = false;
  $("#userbox").innerHTML = `<span class="email">${esc(state.user.email)} · ${esc(state.user.role)}</span>
    <button class="btn sm" id="logout">Sign out</button>`;
  $("#logout").onclick = async () => { await POST("/api/auth/logout"); state.user = null; renderLogin(); };
}

function renderLogin() {
  $("#nav").hidden = true;
  $("#userbox").innerHTML = "";
  main.innerHTML = `
    <div class="card login">
      <h1>Sign in to LiftLab</h1>
      <p class="sub">Experimentation for every site you manage.</p>
      <form id="login-form">
        <label class="field"><span>Email</span><input type="email" name="email" required autocomplete="username"></label>
        <label class="field"><span>Password</span><input type="password" name="password" required autocomplete="current-password"></label>
        <button class="btn primary" style="width:100%;justify-content:center">Sign in</button>
      </form>
    </div>`;
  $("#login-form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      state.user = await POST("/api/auth/login", formData(e.target));
      if (!location.hash || location.hash === "#/") location.hash = "#/sites"; else route();
    } catch (err) { toast(err.message, true); }
  };
}

// ================================================================== SITES ==
async function viewSites() {
  const sites = await GET("/api/sites");
  main.innerHTML = `
    <div class="page-head">
      <div class="grow"><h1>Sites</h1><div class="sub">Each client site gets one snippet and one activation switch.</div></div>
      <button class="btn primary" id="new-site">+ New site</button>
    </div>
    ${sites.length ? `<div class="grid cols-3">${sites.map(siteCard).join("")}</div>` :
      `<div class="card empty"><div class="big">🧪</div><p>No sites yet. Add a client site to get its install snippet.</p></div>`}`;
  $("#new-site").onclick = () => modal(`
      <h2>New site</h2>
      <form id="f">
        <label class="field"><span>Name</span><input type="text" name="name" required placeholder="Acme Co — main site"></label>
        <label class="field"><span>Domains</span><input type="text" name="domains" placeholder="acme.com, shop.acme.com">
          <div class="help">Snippet only runs and accepts data on these domains (subdomains included). Leave empty to allow any.</div></label>
        <div class="row end"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Create</button></div>
      </form>`, (m, close) => {
    $("#f", m).onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      try {
        const s = await POST("/api/sites", { name: d.name, domains: d.domains.split(/[\s,]+/).filter(Boolean) });
        close(); location.hash = `#/sites/${s.id}/install`;
      } catch (err) { toast(err.message, true); }
    };
  });
  bindActivationSwitches();
}

function siteCard(s) {
  return `<div class="card">
    <div class="row" style="justify-content:space-between;align-items:flex-start">
      <div><a href="#/sites/${s.id}"><b style="font-size:15px">${esc(s.name)}</b></a>
        <div class="small muted">${esc((s.domains || []).join(", ") || "any domain")}</div></div>
      ${activationSwitch(s)}
    </div>
    <div class="row small muted" style="margin-top:12px">
      <span class="badge ${s.running_experiments ? "running" : ""}">${s.running_experiments} running</span>
      <a href="#/sites/${s.id}/install">Install</a> · <a href="#/sites/${s.id}">Experiments</a>
    </div></div>`;
}

function activationSwitch(s) {
  return `<label class="switch" title="Master switch: when off, visitors see the site exactly as normal">
    <input type="checkbox" data-activate="${s.id}" ${s.active ? "checked" : ""}><span class="track"></span>
    <span class="small">${s.active ? "Active" : "Off"}</span></label>`;
}

function bindActivationSwitches(after) {
  $$("[data-activate]").forEach((el) => {
    el.onchange = async () => {
      try {
        const s = await POST(`/api/sites/${el.dataset.activate}/activate`, { active: el.checked });
        el.parentElement.querySelector(".small").textContent = s.active ? "Active" : "Off";
        toast(s.active ? "Site activated — running experiments go live within ~60s" : "Site deactivated — visitors see the original site");
        after && after(s);
      } catch (e) { el.checked = !el.checked; toast(e.message, true); }
    };
  });
}

async function viewSite(siteId, tab = "experiments") {
  const site = await GET(`/api/sites/${siteId}`);
  const tabs = [["experiments", "Experiments"], ["install", "Install & verify"], ["settings", "Settings"], ["export", "Raw data"]];
  main.innerHTML = `
    <div class="page-head">
      <div class="grow"><div class="crumbs"><a href="#/sites">Sites</a> /</div><h1>${esc(site.name)}</h1>
        <div class="sub">${esc((site.domains || []).join(", ") || "any domain")} · key <code>${esc(site.site_key)}</code></div></div>
      ${activationSwitch(site)}
    </div>
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/sites/${siteId}/${k}" class="${k === tab ? "active" : ""}">${l}</a>`).join("")}</nav>
    <section id="tab"></section>`;
  bindActivationSwitches();
  const el = $("#tab");
  if (tab === "install") return siteInstall(site, el);
  if (tab === "settings") return siteSettings(site, el);
  if (tab === "export") return siteExport(site, el);
  return siteExperiments(site, el);
}

async function siteExperiments(site, el) {
  const exps = await GET(`/api/sites/${site.id}/experiments`);
  el.innerHTML = `
    ${site.active ? "" : `<div class="banner warn"><span class="ico">⏻</span><div><strong>Site is off.</strong>
      Experiments won't be served until you flip the activation switch (top right). Use preview links to QA drafts meanwhile.</div></div>`}
    <div class="row" style="margin-bottom:14px"><div class="grow"></div>
      <button class="btn primary" id="new-exp">+ New experiment</button></div>
    ${exps.length ? `<div class="card table-wrap" style="padding:0"><table>
      <thead><tr><th>Experiment</th><th>Type</th><th>Status</th><th class="num">Variations</th><th class="num">Goals</th><th>Started</th></tr></thead>
      <tbody>${exps.map((e) => `<tr>
        <td><a href="#/experiments/${e.id}"><b>${esc(e.name)}</b></a>${e.hypothesis ? `<div class="small muted">${esc(e.hypothesis.slice(0, 110))}</div>` : ""}</td>
        <td>${TYPE_LABEL[e.type]}${e.allocation === "bandit" ? ' <span class="badge accent">bandit</span>' : ""}</td>
        <td>${statusBadge(e.status)}</td><td class="num">${e.variation_count}</td><td class="num">${e.goal_count}</td>
        <td class="small">${e.started_at ? new Date(e.started_at).toLocaleDateString() : "—"}</td></tr>`).join("")}</tbody></table></div>` :
      `<div class="card empty"><div class="big">🚀</div><p>No experiments yet.</p></div>`}`;
  $("#new-exp").onclick = () => newExperimentModal(site);
}

function newExperimentModal(site) {
  modal(`
    <h2>New experiment</h2>
    <form id="f">
      <label class="field"><span>Name</span><input type="text" name="name" required placeholder="Homepage hero — benefit-led headline"></label>
      <label class="field"><span>Type</span><select name="type">
        <option value="ab">A/B(/n) test — change elements on the page</option>
        <option value="mvt">Multivariate — test combinations of several elements</option>
        <option value="split_url">Split URL — send traffic to a different page</option></select></label>
      <label class="field"><span>Page URL</span><input type="url" name="control_url" placeholder="https://acme.com/pricing">
        <div class="help">Where the test runs (you can add more targeting rules later).</div></label>
      <label class="field"><span>Hypothesis</span><textarea name="hypothesis" placeholder="Because we saw [data], we believe [change] will cause [impact] for [audience]. We'll know when [metric] moves."></textarea></label>
      <div class="row end"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Create</button></div>
    </form>`, (m, close) => {
    $("#f", m).onsubmit = async (e) => {
      e.preventDefault();
      try {
        const exp = await POST(`/api/sites/${site.id}/experiments`, formData(e.target));
        close(); location.hash = `#/experiments/${exp.id}/variations`;
      } catch (err) { toast(err.message, true); }
    };
  });
}

async function siteInstall(site, el) {
  const [inst, ver] = await Promise.all([GET(`/api/sites/${site.id}/install`), GET(`/api/sites/${site.id}/verify`)]);
  el.innerHTML = `
    <div class="grid cols-2">
      <div class="card"><h2>1 · Add the snippet</h2>
        <p class="sub">Paste into the <code>&lt;head&gt;</code> of every page, as high as possible (before analytics). It's synchronous on purpose: that's what prevents flicker.</p>
        <pre id="snip">${esc(inst.snippet)}</pre><button class="btn sm" data-copy="snip">Copy</button>
        <details style="margin-top:14px"><summary>Google Tag Manager alternative</summary>
          <p class="small muted">${esc(inst.gtm_note)}</p><pre id="gtm">${esc(inst.gtm)}</pre><button class="btn sm" data-copy="gtm">Copy</button></details>
      </div>
      <div class="card"><h2>2 · Verify & activate</h2>
        <div class="banner ${ver.installed ? "good" : "warn"}"><span class="ico">${ver.installed ? "✓" : "…"}</span><div>
          <strong>${ver.installed ? "Snippet is reporting" : "No data received yet"}</strong>
          ${ver.installed ? `Last event ${fmtDate(ver.last_event_at)} from <span class="small">${esc(ver.last_url)}</span>` :
            "Install the snippet, activate the site, then load a page."}</div></div>
        <p>The activation switch is your master control. While it's <b>off</b>, the snippet ships nothing: the client's normal site and funnel run untouched and their analytics stays the baseline.</p>
        <div class="row">${activationSwitch(site)}<button class="btn sm" id="recheck">Re-check</button></div>
      </div>
      <div class="card"><h2>3 · Track conversions (optional)</h2>
        <p class="sub">Click, page-view, form, scroll and time goals need no code. For custom events and revenue:</p>
        <pre id="trk">${esc(inst.track_example)}</pre><button class="btn sm" data-copy="trk">Copy</button></div>
      <div class="card"><h2>QA tools</h2>
        <ul class="list-plain">${Object.values(inst.qa).map((q) => `<li>${esc(q)}</li>`).join("")}</ul>
        <p class="small muted">Every exposure is also pushed to <code>dataLayer</code> (event <code>liftlab_exposure</code>), GA4 (<code>experience_impression</code>), Segment, Mixpanel, Heap, Clarity and Hotjar when present, so you can cross-check against the client's own analytics.</p></div>
    </div>`;
  $$("[data-copy]").forEach((b) => (b.onclick = () => copyText($("#" + b.dataset.copy).textContent)));
  $("#recheck").onclick = () => route();
  bindActivationSwitches();
}

async function siteSettings(site, el) {
  const s = site.settings, a = s.analytics || {};
  el.innerHTML = `
    <form id="f" class="grid cols-2">
      <div class="card"><h2>General</h2>
        <label class="field"><span>Name</span><input type="text" name="name" value="${esc(site.name)}"></label>
        <label class="field"><span>Domains</span><input type="text" name="domains" value="${esc((site.domains || []).join(", "))}"></label>
        <label class="field"><span>Cookie domain</span><input type="text" name="cookieDomain" value="${esc(s.cookieDomain)}" placeholder=".acme.com">
          <div class="help">Set to share visitor IDs across subdomains (needed for split-URL tests between subdomains).</div></label>
        <label class="field"><span>Funnel domains</span><input type="text" name="linkedDomains" value="${esc((s.linkedDomains || []).join(", "))}" placeholder="quote.acme-insurance.com, checkout.acme.com">
          <div class="help">Other domains in your funnel that run this same snippet. Links and forms to them (and to the domains above) carry the visitor and their variation along, so the Journey report follows them.</div></label>
        <label class="field"><span>Section attribute</span><input type="text" name="targetAttribute" value="${esc(s.targetAttribute || "data-compid")}" placeholder="data-compid">
          <div class="help">The attribute your page uses to identify sections. A variation's "Target section" value is matched against it, e.g. <code>${esc(s.targetAttribute || "data-compid")}="Hero-123"</code>.</div></label>
      </div>
      <div class="card"><h2>Rendering & tracking</h2>
        <div class="checks stack" style="flex-direction:column">
          <label><input type="checkbox" name="antiFlicker" ${s.antiFlicker ? "checked" : ""}> Anti-flicker (hide page until changes apply)</label>
          <label><input type="checkbox" name="clickTracking" ${s.clickTracking ? "checked" : ""}> Record all clicks (click maps)</label>
          <label><input type="checkbox" name="requireConsent" ${s.requireConsent ? "checked" : ""}> Require consent before testing (<code>liftlab.push(['consent', true])</code>)</label>
          <label><input type="checkbox" name="respectDnt" ${s.respectDnt ? "checked" : ""}> Respect Do-Not-Track / Global Privacy Control</label>
        </div>
        <label class="field" style="margin-top:12px"><span>Anti-flicker timeout (ms)</span><input type="number" name="antiFlickerMs" value="${s.antiFlickerMs}" min="200" max="5000"></label>
      </div>
      <div class="card"><h2>Analytics integrations</h2>
        <p class="small muted">Exposure events are mirrored into these tools if they exist on the page.</p>
        <div class="checks">${["dataLayer", "ga4", "segment", "mixpanel", "heap", "clarity", "hotjar"].map((k) =>
          `<label><input type="checkbox" name="an_${k}" ${a[k] !== false ? "checked" : ""}> ${k}</label>`).join("")}</div>
        <label class="field" style="margin-top:12px"><span>dataLayer event name</span><input type="text" name="an_eventName" value="${esc(a.eventName || "liftlab_exposure")}"></label>
      </div>
      <div class="card"><h2>Danger zone</h2>
        <div class="row"><button type="button" class="btn danger" id="rotate">Rotate site key</button>
        <button type="button" class="btn danger" id="del">Delete site</button></div>
        <p class="small muted">Rotating the key breaks the installed snippet until it's updated.</p></div>
      <div class="row"><button class="btn primary">Save settings</button></div>
    </form>`;
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    const analytics = { eventName: d.an_eventName };
    ["dataLayer", "ga4", "segment", "mixpanel", "heap", "clarity", "hotjar"].forEach((k) => (analytics[k] = d["an_" + k]));
    await guarded(e.submitter, async () => {
      await PATCH(`/api/sites/${site.id}`, {
        name: d.name, domains: d.domains.split(/[\s,]+/).filter(Boolean),
        settings: { cookieDomain: d.cookieDomain, linkedDomains: String(d.linkedDomains || "").split(/[\s,]+/).filter(Boolean), targetAttribute: (d.targetAttribute || "").trim() || "data-compid", antiFlicker: d.antiFlicker, clickTracking: d.clickTracking,
          requireConsent: d.requireConsent, respectDnt: d.respectDnt, antiFlickerMs: d.antiFlickerMs, analytics },
      });
      toast("Saved");
    });
  };
  $("#rotate").onclick = async () => { if (confirm("Rotate the site key? The current snippet stops working.")) { await POST(`/api/sites/${site.id}/rotate-key`); route(); } };
  $("#del").onclick = async () => { if (confirm("Delete this site and ALL its experiments and data?")) { await DEL(`/api/sites/${site.id}`); location.hash = "#/sites"; } };
}

async function siteExport(site, el) {
  const exps = await GET(`/api/sites/${site.id}/experiments`);
  el.innerHTML = `
    <div class="card"><h2>Raw event export</h2>
      <p class="sub">Every exposure, page view, click, goal and custom event, as recorded. Stream it into a warehouse with an API key:
        <code>curl -H "Authorization: Bearer ll_…" "${location.origin}/api/export/events?site_id=${site.id}&format=ndjson"</code></p>
      <form id="f" class="grid cols-4">
        <label class="field"><span>Experiment</span><select name="experiment_id"><option value="">All</option>
          ${exps.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Event types</span><select name="type"><option value="">All</option>
          <option>exposure</option><option>pageview</option><option>click</option><option>goal</option><option>custom</option></select></label>
        <label class="field"><span>From</span><input type="text" name="from" placeholder="2026-01-01"></label>
        <label class="field"><span>To</span><input type="text" name="to" placeholder="2026-12-31T23:59"></label>
        <label class="field"><span>Format</span><select name="format"><option>csv</option><option>ndjson</option><option>json</option></select></label>
        <div class="field" style="align-self:end"><button class="btn primary">Download</button></div>
      </form></div>`;
  $("#f").onsubmit = (e) => {
    e.preventDefault();
    const d = formData(e.target);
    const q = new URLSearchParams({ site_id: site.id, format: d.format });
    ["experiment_id", "type", "from", "to"].forEach((k) => d[k] && q.set(k, d[k]));
    location.href = `/api/export/events?${q}`;
  };
}

// ============================================================ EXPERIMENT ==
async function viewExperiment(expId, tab = "results") {
  const exp = await GET(`/api/experiments/${expId}`);
  const site = await GET(`/api/sites/${exp.site_id}`);
  const tabs = [["results", "Results"], ["journey", "Journey"], ["variations", exp.type === "mvt" ? "Factors & combinations" : "Variations"],
    ["goals", "Goals"], ["targeting", "Targeting"], ["settings", "Stats & settings"], ["casestudy", "Case study"], ["export", "Export"]];
  main.innerHTML = `
    <div class="page-head">
      <div class="grow"><div class="crumbs"><a href="#/sites">Sites</a> / <a href="#/sites/${site.id}">${esc(site.name)}</a> /</div>
        <h1>${esc(exp.name)} ${statusBadge(exp.status)}</h1>
        <div class="sub">${TYPE_LABEL[exp.type]}${exp.allocation === "bandit" ? " · multi-armed bandit" : ""} · ${exp.variations.length} variations ·
          ${exp.started_at ? "started " + fmtDate(exp.started_at) : "not started"}${exp.ended_at ? " · ended " + fmtDate(exp.ended_at) : ""}</div></div>
      <div class="row no-print" id="lifecycle"></div>
    </div>
    ${!site.active && exp.status === "running" ? `<div class="banner warn"><span class="ico">⏻</span><div><strong>Running, but the site is switched off.</strong> Activate <a href="#/sites/${site.id}">${esc(site.name)}</a> to serve this experiment.</div></div>` : ""}
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/experiments/${expId}/${k}" class="${k === tab ? "active" : ""}">${l}</a>`).join("")}</nav>
    <section id="tab"></section>`;
  renderLifecycle(exp);
  const el = $("#tab");
  const views = { results: expResults, journey: expJourney, variations: exp.type === "mvt" ? expFactors : expVariations, goals: expGoals,
    targeting: expTargeting, settings: expSettings, casestudy: expCaseStudy, export: expExport };
  await (views[tab] || expResults)(exp, el, site);
}

function renderLifecycle(exp) {
  const box = $("#lifecycle");
  const b = [];
  if (exp.status === "draft") b.push(`<button class="btn good" data-act="start">▶ Launch</button>`);
  if (exp.status === "paused") b.push(`<button class="btn good" data-act="start">▶ Resume</button>`);
  if (exp.status === "running") b.push(`<button class="btn" data-act="pause">❚❚ Pause</button>`);
  if (["running", "paused"].includes(exp.status)) b.push(`<button class="btn" data-act="stop">■ Stop</button>`);
  b.push(`<button class="btn" data-act="duplicate">Duplicate</button>`);
  if (["completed", "draft", "paused"].includes(exp.status)) b.push(`<button class="btn" data-act="archive">Archive</button>`);
  if (exp.status !== "running") b.push(`<button class="btn danger" data-act="delete">Delete</button>`);
  box.innerHTML = b.join("");
  box.onclick = async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === "stop") return stopModal(exp);
    if (act === "delete" && !confirm("Delete this experiment and its data?")) return;
    if (act === "start" && exp.status === "draft" && !confirm("Launch now? Visitors matching targeting will start being bucketed.")) return;
    await guarded(btn, async () => {
      if (act === "delete") { await DEL(`/api/experiments/${exp.id}`); location.hash = `#/sites/${exp.site_id}`; return; }
      const r = await POST(`/api/experiments/${exp.id}/${act}`);
      if (r && r.warning) toast(r.warning, true); else toast("Done");
      if (act === "duplicate") location.hash = `#/experiments/${r.id}/variations`; else route();
    });
  };
}

function stopModal(exp) {
  modal(`<h2>Stop experiment</h2>
    <p class="sub">Stopping ends data collection. Pick the winner to record the decision (used in the case study). Then implement it permanently on the site.</p>
    <label class="field"><span>Winner</span><select id="w"><option value="">No winner / inconclusive</option>
      ${exp.variations.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join("")}</select></label>
    <div class="row end"><button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Stop experiment</button></div>`,
  (m, close) => {
    $("#go", m).onclick = async (e) => guarded(e.target, async () => {
      const w = $("#w", m).value;
      await POST(`/api/experiments/${exp.id}/stop`, { winner_variation_id: w ? Number(w) : null });
      close(); go(`#/experiments/${exp.id}/casestudy`);
    });
  });
}

// --------------------------------------------------------------- results --
const REC_STYLE = { winner: ["good", "🏆"], trending_winner: ["info", "📈"], loser: ["bad", "↓"], inconclusive: ["warn", "≈"],
  keep_running: ["info", "⏳"], collecting: ["info", "⏳"], srm_warning: ["bad", "⚠"], no_goal: ["warn", "!"] };

async function expResults(exp, el) {
  if (exp.status === "draft") {
    el.innerHTML = `<div class="card empty"><div class="big">🧪</div><p>This experiment hasn't launched yet. Set up variations and goals, QA with preview links, then press <b>Launch</b>.</p></div>`;
    return;
  }
  const r = await GET(`/api/experiments/${exp.id}/results`);
  const goalSel = Number(sessionStorage.getItem("goal_" + exp.id)) || r.primary_goal_id;
  const goal = r.goals.find((g) => g.goal_id === goalSel) || r.goals[0];
  const rec = r.recommendation || {};
  const [cls, ico] = REC_STYLE[rec.status] || ["info", "i"];
  const pw = r.power || {};
  const best = goal ? goal.variations.slice(1).reduce((a, b) => (!a || (b.lift ?? -9) > (a.lift ?? -9) ? b : a), null) : null;
  el.innerHTML = `
    <div class="banner ${cls}"><span class="ico">${ico}</span><div><strong>${esc((rec.status || "").replace(/_/g, " "))}</strong>${esc(rec.message || "")}</div></div>
    <div class="grid cols-4" style="margin-bottom:16px">
      <div class="kpi"><div class="label">Visitors</div><div class="value">${num(r.total_visitors)}</div><div class="hint">${r.runtime_days} days running</div></div>
      <div class="kpi"><div class="label">Best lift (${esc(goal?.name || "—")})</div><div class="value ${best && best.lift > 0 ? "pos" : best && best.lift < 0 ? "neg" : ""}">${best ? signedPct(best.lift) : "—"}</div>
        <div class="hint">${best ? esc(best.name) : ""}</div></div>
      <div class="kpi"><div class="label">${goal?.engine === "bayesian" ? "Chance to beat control" : "Confidence"}</div>
        <div class="value">${best ? pct(goal.engine === "bayesian" ? best.prob_beat_control : best.confidence, 1) : "—"}</div>
        <div class="hint">${esc(goal?.engine || "")} engine · threshold ${pct(r.settings.confidence, 0)}</div></div>
      <div class="kpi"><div class="label">Sample progress</div><div class="value">${pw.progress != null ? pct(pw.progress, 0) : "—"}</div>
        <div class="progress"><div style="width:${Math.round((pw.progress || 0) * 100)}%"></div></div>
        <div class="hint">${pw.required_per_variant ? `${num(pw.current_min_per_variant)} / ${num(pw.required_per_variant)} per variation` : esc(pw.note || "")}
        ${pw.est_days_remaining != null ? ` · ~${pw.est_days_remaining} days left` : ""}</div></div>
    </div>
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Goal performance</h2>
        <select id="goalsel" style="width:auto">${r.goals.map((g) => `<option value="${g.goal_id}" ${g.goal_id === goal?.goal_id ? "selected" : ""}>${esc(g.name)}${g.goal_id === r.primary_goal_id ? " (primary)" : ""}</option>`).join("")}</select></div>
      ${goal ? goalTable(goal, r.settings) : "<p class='muted'>No goals.</p>"}
      <p class="small muted">Lift interval: ${goal?.engine === "sequential" ? `${pct(r.settings.confidence, 0)} always-valid (sequential) interval, consistent with the significance call` : `${pct(r.settings.confidence, 0)} confidence interval for relative lift (delta method)`}.
      ${goal?.variations.length > 2 && r.settings.correction === "holm" ? "P-values are Holm-Bonferroni adjusted for multiple variations." : ""}
      Sequential (always-valid) p-values let you check results any time without inflating false positives.</p>
    </div>
    <div class="grid cols-2">
      <div class="card"><h2>Conversion rate over time (cumulative)</h2><div class="chart-box"><canvas id="ts"></canvas></div>
        <p class="small muted">Lines that cross early and converge are normal — don't stop on an early spike.</p></div>
      <div class="card"><h2>Data quality</h2>
        <div class="banner ${r.srm.mismatch ? "bad" : "good"}" style="margin-bottom:10px"><span class="ico">${r.srm.mismatch ? "⚠" : "✓"}</span><div>
          <strong>Sample ratio ${r.srm.mismatch ? "MISMATCH" : "OK"}</strong>χ² = ${(r.srm.chi2 || 0).toFixed(2)}, p = ${(r.srm.p_value ?? 1).toPrecision(3)}${r.srm.skipped ? " (skipped for bandit allocation)" : ""}</div></div>
        <table><tbody>${r.variations.map((v) => `<tr><td>${esc(v.name)}</td><td class="num">${num(v.visitors)}</td><td class="num muted">weight ${v.weight}</td></tr>`).join("")}</tbody></table>
        <h3>Power</h3>
        <p class="small">Baseline ${pct(pw.baseline_rate)} · planned MDE ${pct(pw.mde, 0)} relative ·
          detectable now ≈ ${pw.detectable_mde_now != null ? pct(pw.detectable_mde_now, 1) : "—"} · observed power ${pw.observed_power != null ? pct(pw.observed_power, 0) : "—"}</p>
      </div>
    </div>
    ${r.mvt ? mvtCard(r.mvt) : ""}
    ${r.segments ? segmentCard(r.segments) : ""}
    <div class="card" id="clicks"><h2>Click tracking</h2><div class="muted">Loading clicks…</div></div>`;
  $("#goalsel").onchange = (e) => { sessionStorage.setItem("goal_" + exp.id, e.target.value); expResults(exp, el); };
  drawTimeseries(r.timeseries);
  $$("[data-seg]").forEach((b) => (b.onclick = () => {
    $$("[data-seg]").forEach((x) => x.classList.toggle("primary", x === b));
    $$("[data-segtable]").forEach((t) => (t.hidden = t.dataset.segtable !== b.dataset.seg));
  }));
  loadClicks(exp);
}

function ciBar(lo, hi, scale) {
  if (lo == null || hi == null) return '<div class="ci-bar"></div>';
  const s = Math.max(scale, 0.05);
  const L = Math.max(0, Math.min(100, 50 + (lo / s) * 50)), R = Math.max(0, Math.min(100, 50 + (hi / s) * 50));
  const cls = lo > 0 ? "pos" : hi < 0 ? "neg" : "";
  return `<div class="ci-bar" title="${signedPct(lo)} to ${signedPct(hi)}"><span class="${cls}" style="left:${L}%;width:${Math.max(R - L, 1)}%"></span></div>`;
}

function goalTable(goal, cfg) {
  const rows = goal.variations;
  const hasRev = rows.some((r) => r.revenue);
  const eng = goal.engine;
  const ctrlRate = rows[0].rate;
  // Show the interval that matches the decision rule: always-valid CI for sequential, else fixed-horizon.
  rows.forEach((r) => {
    r._ci = r.lift_ci || [null, null];
    if (eng === "sequential" && r.seq_ci && r.seq_ci[0] != null && ctrlRate > 0) r._ci = [r.seq_ci[0] / ctrlRate, r.seq_ci[1] / ctrlRate];
  });
  const scale = Math.max(...rows.slice(1).map((r) => Math.max(Math.abs(r._ci[0] || 0), Math.abs(r._ci[1] || 0))), 0.05);
  return `<div class="table-wrap"><table>
    <thead><tr><th>Variation</th><th class="num">Visitors</th><th class="num">Conversions</th><th class="num">Conv. rate</th>
      <th class="num">Lift</th><th>Lift interval</th><th class="num">${eng === "bayesian" ? "P(beat ctrl)" : "Confidence"}</th>
      <th class="num">P(best)</th>${hasRev ? '<th class="num">Rev / visitor</th><th class="num">Rev lift</th>' : ""}<th></th></tr></thead>
    <tbody>${rows.map((r) => {
      const sig = r.is_control ? '<span class="badge">baseline</span>' : r.significant
        ? `<span class="badge ${r.direction === "up" ? "good" : "bad"}">${r.direction === "up" ? "winner" : "loser"}</span>`
        : '<span class="badge">not sig.</span>';
      const conf = r.is_control ? "—" : pct(eng === "bayesian" ? r.prob_beat_control : r.confidence, 1);
      const tip = r.is_control ? "" : `p=${(r.p_value ?? 1).toPrecision(3)}${r.p_adjusted != null && r.p_adjusted !== r.p_value ? ` adj=${r.p_adjusted.toPrecision(3)}` : ""} seq p=${(r.seq_p_value ?? 1).toPrecision(3)}`;
      return `<tr class="${r.is_control ? "control" : ""}">
        <td><b>${esc(r.name)}</b></td><td class="num">${num(r.visitors)}</td><td class="num">${num(r.conversions)}</td>
        <td class="num">${pct(r.rate)}<div class="small muted">${pct(r.rate_ci[0])}–${pct(r.rate_ci[1])}</div></td>
        <td class="num ${r.lift > 0 ? "pos" : r.lift < 0 ? "neg" : ""}">${r.is_control ? "—" : signedPct(r.lift)}</td>
        <td>${r.is_control ? "" : ciBar(r._ci[0], r._ci[1], scale) + `<div class="small muted">${signedPct(r._ci[0])} … ${signedPct(r._ci[1])}</div>`}</td>
        <td class="num" title="${esc(tip)}">${conf}</td><td class="num">${pct(r.prob_best, 0)}</td>
        ${hasRev ? `<td class="num">${r.revenue ? money(r.revenue.per_visitor) : "—"}</td><td class="num">${r.revenue && r.revenue.lift != null ? signedPct(r.revenue.lift) + `<div class="small muted">p=${r.revenue.p_value.toPrecision(2)}</div>` : "—"}</td>` : ""}
        <td>${sig}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

function drawTimeseries(ts) {
  if (!ts || !window.Chart || !ts.days.length) return;
  const palette = ["#6b7280", "#7c3aed", "#0891b2", "#ea580c", "#16a34a", "#db2777", "#ca8a04", "#2563eb"];
  const css = getComputedStyle(document.documentElement);
  charts.push(new Chart($("#ts"), {
    type: "line",
    data: { labels: ts.days, datasets: ts.series.map((s, i) => ({ label: s.name, data: s.points.map((p) => +(p.cum_rate * 100).toFixed(3)),
      borderColor: palette[i % palette.length], backgroundColor: palette[i % palette.length], tension: .25, pointRadius: 2, borderWidth: 2 })) },
    options: { maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
      scales: { y: { ticks: { callback: (v) => v + "%", color: css.getPropertyValue("--muted") }, grid: { color: css.getPropertyValue("--border") } },
        x: { ticks: { color: css.getPropertyValue("--muted") }, grid: { display: false } } },
      plugins: { legend: { position: ts.series.length > 4 ? "bottom" : "top", labels: { color: css.getPropertyValue("--text"), boxWidth: 12, font: { size: ts.series.length > 4 ? 10 : 12 } } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y.toFixed(2)}%` } } } },
  }));
}

function mvtCard(mvt) {
  return `<div class="card"><h2>Factor contributions (main effects)</h2>
    <p class="small muted">Each level is compared to the original level of the same factor, averaged over all other factors. "Influence" is the share of total spread in conversion rate explained by the factor.</p>
    <div class="grid cols-2">${mvt.map((f) => `<div><h3>${esc(f.factor)} <span class="badge accent">influence ${pct(f.importance_share, 0)}</span></h3>
      <table><thead><tr><th>Level</th><th class="num">Visitors</th><th class="num">Rate</th><th class="num">Lift</th><th class="num">p</th></tr></thead>
      <tbody>${f.levels.map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${num(l.visitors)}</td><td class="num">${pct(l.rate)}</td>
        <td class="num ${l.lift > 0 ? "pos" : l.lift < 0 ? "neg" : ""}">${l.lift != null ? signedPct(l.lift) : "—"}</td>
        <td class="num">${l.p_value != null ? l.p_value.toPrecision(2) + (l.significant ? " ✓" : "") : "—"}</td></tr>`).join("")}</tbody></table></div>`).join("")}</div></div>`;
}

function segmentCard(seg) {
  const dims = ["device", "browser", "is_new"];
  const label = { device: "Device", browser: "Browser", is_new: "New vs returning" };
  return `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Segments</h2>
    <div class="row">${dims.map((d, i) => `<button class="btn sm ${i === 0 ? "primary" : ""}" data-seg="${d}">${label[d]}</button>`).join("")}</div></div>
    <p class="small muted">${esc(seg.note)}</p>
    ${dims.map((d, i) => `<div class="table-wrap" data-segtable="${d}" ${i ? "hidden" : ""}><table>
      <thead><tr><th>Segment</th><th>Variation</th><th class="num">Visitors</th><th class="num">Rate</th><th class="num">Lift</th><th class="num">p</th></tr></thead>
      <tbody>${(seg[d] || []).map((s) => s.variations.map((v, j) => `<tr class="${j === 0 ? "control" : ""}">
        <td>${j === 0 ? `<b>${esc(s.segment)}</b>` : ""}</td><td>${esc(v.name)}</td><td class="num">${num(v.visitors)}</td><td class="num">${pct(v.rate)}</td>
        <td class="num ${v.lift > 0 ? "pos" : v.lift < 0 ? "neg" : ""}">${v.lift != null ? signedPct(v.lift) : "—"}</td>
        <td class="num">${v.p_value != null ? v.p_value.toPrecision(2) : "—"}</td></tr>`).join("")).join("")}</tbody></table></div>`).join("")}</div>`;
}

async function loadClicks(exp) {
  const box = $("#clicks");
  try {
    const c = await GET(`/api/experiments/${exp.id}/clicks`);
    const any = c.variations.some((v) => v.top_elements.length);
    if (!any) { box.innerHTML = `<h2>Click tracking</h2><p class="muted">No clicks recorded yet. Turn on "Record all clicks" in site settings to see the most-clicked elements per variation.</p>`; return; }
    box.innerHTML = `<h2>Click tracking</h2><p class="small muted">Most-clicked elements per variation. Turn any element into a goal from the Goals tab.</p>
      <div class="grid cols-2">${c.variations.map((v, i) => `<div><h3>${esc(v.name)}</h3>
        <canvas class="clickmap" data-points='${JSON.stringify(v.points)}' width="600" height="360"></canvas>
        <table><thead><tr><th>Element</th><th class="num">Clicks</th></tr></thead><tbody>
        ${v.top_elements.slice(0, 10).map((t) => `<tr><td><code class="small">${esc(t.selector)}</code><div class="small muted">${esc(t.text)}</div></td><td class="num">${num(t.clicks)}</td></tr>`).join("") || "<tr><td class='muted'>none</td></tr>"}
        </tbody></table></div>`).join("")}</div>`;
    $$("canvas.clickmap", box).forEach(drawClickmap);
  } catch (e) { box.innerHTML = `<h2>Click tracking</h2><p class="muted">${esc(e.message)}</p>`; }
}

function drawClickmap(canvas) {
  const pts = JSON.parse(canvas.dataset.points || "[]");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const maxY = Math.max(1200, ...pts.map((p) => p[1]));
  ctx.clearRect(0, 0, W, H);
  ctx.globalCompositeOperation = "lighter";
  pts.forEach(([x, y]) => {
    const cx = x * W, cy = (y / maxY) * H;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 14);
    g.addColorStop(0, "rgba(239,68,68,.35)"); g.addColorStop(1, "rgba(239,68,68,0)");
    ctx.fillStyle = g; ctx.fillRect(cx - 14, cy - 14, 28, 28);
  });
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "rgba(120,120,140,.8)"; ctx.font = "11px sans-serif";
  ctx.fillText(`${pts.length} clicks · page height ≈ ${maxY}px`, 8, H - 8);
}

// ------------------------------------------------------------ variations --
async function expVariations(exp, el) {
  const editable = true;
  try { exp._site = await GET(`/api/sites/${exp.site_id}`); } catch { exp._site = null; }
  el.innerHTML = `
    ${exp.status === "running" ? `<div class="banner warn"><span class="ico">!</span><div><strong>This experiment is live.</strong>Changing variation code mid-test mixes two experiences into one result. Prefer pausing, duplicating, and relaunching.</div></div>` : ""}
    <div class="card" id="ai-card"><h2>✨ Design → code with Claude</h2>
      <p class="sub">Upload a mockup (PNG/JPG/WebP) and/or describe the change. Claude reads the live page HTML and writes the CSS/JS for a variation. Generated code is saved as a <b>draft that must be reviewed and approved</b> before it can launch.</p>
      <form id="ai-form" class="grid cols-2">
        <div>
          <label class="field"><span>Design images</span><input type="file" name="images" accept="image/png,image/jpeg,image/webp,image/gif" multiple></label>
          <label class="field"><span>Notes for Claude</span><textarea name="instructions" placeholder="Replace the hero with the mockup. Keep the existing signup form. CTA copy: 'Start free trial'."></textarea></label>
        </div>
        <div>
          <label class="field"><span>Page URL to snapshot</span><input type="url" name="page_url" placeholder="${esc((exp.url_rules[0] || {}).value || "https://…")}">
            <div class="help">Defaults to the experiment's page. Pages behind login? Paste the HTML below instead.</div></label>
          <label class="field"><span>Page HTML (optional)</span><textarea name="page_html" class="code" style="min-height:70px" placeholder="<section class='hero'>…</section>"></textarea></label>
          <label class="field"><span>Target section</span><input type="text" name="target" value="${esc(sharedTarget(exp))}" placeholder="e.g. AllstateSnippet-a39867e0-…" spellcheck="false">
            <div class="help">The section's <code>${esc(targetAttr(exp))}</code> value. Claude only sees and changes that section.</div></label>
          <label class="field"><span>Write into</span><select name="variation_id"><option value="">New variation</option>
            ${exp.variations.filter((v) => !v.is_control).map((v) => `<option value="${v.id}">${esc(v.name)} (revise)</option>`).join("")}</select></label>
        </div>
        <div><button class="btn primary">Generate variation</button> <span class="small muted">Takes 30–90s.</span></div>
      </form>
      <div id="ai-out"></div>
    </div>
    <div class="row" style="margin-bottom:12px"><h2 style="margin:0" class="grow">Variations</h2>
      <button class="btn" id="add-var">+ Add variation</button></div>
    <div id="vars">${exp.variations.map((v) => variationCard(exp, v, editable)).join("")}</div>
    <details class="card"><summary>Experiment-wide CSS / JS (runs in every variation, including control)</summary>
      <form id="global-form" style="margin-top:10px">
        <label class="field"><span>Global CSS</span><textarea name="global_css" class="code">${esc(exp.global_css)}</textarea></label>
        <label class="field"><span>Global JS</span><textarea name="global_js" class="code">${esc(exp.global_js)}</textarea></label>
        <button class="btn primary">Save</button></form></details>`;

  $("#ai-form").onsubmit = (e) => { e.preventDefault(); aiGenerate(exp, e.target, e.submitter); };
  $("#add-var").onclick = async (e) => guarded(e.target, async () => {
    if (exp.type === "split_url") {
      const url = prompt("Redirect URL for the new variation:");
      if (!url) return;
      await POST(`/api/experiments/${exp.id}/variations`, { name: `Variation ${String.fromCharCode(65 + exp.variations.length)}`, redirect_url: url });
    } else await POST(`/api/experiments/${exp.id}/variations`, { name: `Variation ${String.fromCharCode(65 + exp.variations.length)}` });
    route();
  });
  $("#global-form").onsubmit = async (e) => { e.preventDefault(); await guarded(e.submitter, async () => { await PATCH(`/api/experiments/${exp.id}`, formData(e.target)); toast("Saved"); }); };
  bindVariationCards(exp);
}

function targetAttr(exp) {
  return ((exp._site || {}).settings || {}).targetAttribute || "data-compid";
}
function pageUrlFor(exp) {
  try { const saved = localStorage.getItem(`ll_page_url_${exp.id}`); if (saved) return saved; } catch { /* storage blocked */ }
  return (exp.url_rules.find((r) => (r.value || "").startsWith("http")) || {}).value || "";
}
function sharedTarget(exp) {
  return (exp.variations.find((x) => !x.is_control && x.target) || {}).target || "";
}

const CODE_PLACEHOLDER = `<h1>New headline</h1>
<a class="btn" href="/quote">Get a quote</a>

<style>
  h1 { color: #0b6b3a; }
</style>

<script>
  ll.find("a.btn").addEventListener("click", () => ll.track("hero_cta"));
</script>`;

// The single code box shows a variation's html, css and js as one block (split again on save).
function variationCode(v) {
  const parts = [];
  if ((v.html || "").trim()) parts.push(v.html.trim());
  if ((v.css || "").trim()) parts.push(`<style>\n${v.css.trim()}\n</style>`);
  if ((v.js || "").trim()) parts.push(`<script>\n${v.js.trim()}\n</script>`);
  return parts.join("\n\n");
}
const CODE_BLOCKS = /<style\b[^>]*>[\s\S]*?<\/style\s*>|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi;

function variationCard(exp, v) {
  const split = exp.type === "split_url";
  return `<div class="var-card" data-var="${v.id}">
    <header><span class="name">${esc(v.name)}</span> <code class="small muted">${esc(v.key)}</code>
      ${v.is_control ? '<span class="badge">control</span>' : ""}${v.ai_generated ? '<span class="badge accent">AI</span>' : ""}
      ${!v.approved ? '<span class="badge warn">needs review</span>' : ""}
      <span class="spacer"></span>
      <button class="btn sm" data-preview="${esc(v.key)}">Preview link</button>
      ${!v.approved ? `<button class="btn sm good" data-approve="${v.id}">Approve</button>` : ""}
      ${!v.is_control && exp.status === "draft" ? `<button class="btn sm danger" data-delvar="${v.id}">Delete</button>` : ""}
    </header>
    <form class="body" data-varform="${v.id}">
      <div class="grid cols-3">
        <label class="field"><span>Name</span><input type="text" name="name" value="${esc(v.name)}"></label>
        <label class="field"><span>Traffic weight</span><input type="number" name="weight" value="${v.weight}" min="0" step="any">
          <div class="help">Relative — e.g. 50/50, or 90/10 for a cautious ramp.</div></label>
        ${split && !v.is_control ? `<label class="field"><span>Redirect URL</span><input type="url" name="redirect_url" value="${esc(v.redirect_url)}"></label>` : ""}
        ${split ? "" : `<label class="field"><span>Target section</span><input type="text" name="target" value="${esc(v.target || "")}" placeholder="${v.is_control ? esc(sharedTarget(exp) || "same as the other variations") : "e.g. AllstateSnippet-a39867e0-…"}" spellcheck="false">
          <div class="help">${v.is_control
            ? "Leave empty to use the same section as the other variations. Visitors are counted only when that section is on the page."
            : `Paste the section's <code>${esc(targetAttr(exp))}</code> value (or any CSS selector). This variation's code only changes that section, and visitors are counted only when it's on the page.`}</div></label>`}
      </div>
      ${v.description ? `<p class="small">${esc(v.description)}</p>` : ""}
      ${v.is_control ? `<p class="small muted">Control is the untouched original experience. Leave it empty.</p>` : split ? "" : `
      <div class="field section-html">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:4px">
          <span class="label">Code</span>
          <span class="row" style="gap:6px;flex-wrap:wrap">
            <input type="url" data-pageurl placeholder="Page URL with this section" value="${esc(pageUrlFor(exp))}">
            <button type="button" class="btn sm" data-loadhtml="${v.id}">Load current HTML</button>
          </span>
        </div>
        <textarea name="code" class="code" spellcheck="false" style="min-height:${variationCode(v) ? 260 : 120}px" placeholder="${esc(CODE_PLACEHOLDER)}">${esc(variationCode(v))}</textarea>
        <div class="help">One block, like Adobe Target: HTML, plus any <code>&lt;style&gt;</code> and <code>&lt;script&gt;</code> tags.
          <ul class="tight">
            <li><b>HTML</b> replaces everything inside the target section. Paste just its contents or the whole section: the section's own tag and <code>${esc(targetAttr(exp))}</code> stay on the page. No HTML means the original markup stays.</li>
            <li><b>&lt;style&gt;</b> only affects the target section.</li>
            <li><b>&lt;script&gt;</b> runs after the HTML is in place. <code>ll.target</code> is the section, <code>ll.find(sel)</code> / <code>ll.findAll(sel)</code> search inside it, and <code>ll.track(name)</code> records an event. <code>&lt;script src="…"&gt;</code> loads that file.</li>
            <li>Replacing the HTML removes anything the site's own scripts attached to the old markup (sliders, menus, form handlers). Re-attach that behavior in a <code>&lt;script&gt;</code>, or leave the HTML out and change the section with script only.</li>
          </ul></div>
      </div>
      <details><summary>Declarative changes (${(v.changes || []).length})</summary>
        <label class="field"><span>JSON list of {selector, action, value, name}</span>
        <textarea name="changes" class="code" spellcheck="false">${esc(JSON.stringify(v.changes || [], null, 2))}</textarea>
        <div class="help">Actions: text, html, attr, style, hide, remove, image, link, class_add, class_remove, insert_before, insert_after, prepend, append. Applied as elements appear (works with SPAs).</div></label>
      </details>`}
      <div class="row" style="margin-top:8px"><button class="btn primary sm">Save</button>
        ${!v.is_control ? `<label class="checks small"><input type="checkbox" name="is_control"> make control</label>` : ""}</div>
    </form></div>`;
}

function bindVariationCards(exp) {
  $$("[data-varform]").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(f);
    if (d.changes !== undefined) {
      try { d.changes = JSON.parse(d.changes || "[]"); } catch { return toast("Declarative changes must be valid JSON", true); }
    }
    if (!d.is_control) delete d.is_control;
    await guarded(e.submitter, async () => {
      const saved = await PATCH(`/api/variations/${f.dataset.varform}`, d);
      // Show the code as it will run (e.g. a pasted section wrapper is unwrapped).
      if (f.elements.code && !d.is_control) f.elements.code.value = variationCode(saved);
      toast("Variation saved");
      if (d.is_control) route();
    });
  }));
  $$("[data-loadhtml]").forEach((b) => (b.onclick = () => guarded(b, async () => {
    const f = b.closest("form");
    const url = $("[data-pageurl]", f).value.trim();
    const ta = f.elements.code;
    const blocks = ta.value.match(CODE_BLOCKS) || [];
    const markup = ta.value.replace(CODE_BLOCKS, "").trim();
    if (markup && !confirm("Replace the HTML in this box with the section's current HTML from the page? Your <style> and <script> blocks are kept.")) return;
    const r = await POST(`/api/experiments/${exp.id}/section-html`, { target: f.elements.target.value, url });
    try { localStorage.setItem(`ll_page_url_${exp.id}`, r.url); } catch { /* storage blocked */ }
    ta.value = [r.html, ...blocks].join("\n\n");
    ta.style.minHeight = "260px";
    toast(`Loaded ${r.selector} — edit it, then Save`);
  })));
  $$("[data-approve]").forEach((b) => (b.onclick = () => guarded(b, async () => {
    if (!confirm("Approve this code to run on the live site? Make sure you've reviewed it and checked it with a preview link.")) return;
    await POST(`/api/variations/${b.dataset.approve}/approve`); toast("Approved"); route();
  })));
  $$("[data-delvar]").forEach((b) => (b.onclick = () => guarded(b, async () => {
    if (!confirm("Delete this variation?")) return;
    await DEL(`/api/variations/${b.dataset.delvar}`); route();
  })));
  $$("[data-preview]").forEach((b) => (b.onclick = () => previewModal(exp, b.dataset.preview)));
}

function previewModal(exp, key) {
  const def = (exp.url_rules.find((r) => (r.value || "").startsWith("http")) || {}).value || "";
  modal(`<h2>Preview link</h2><p class="sub">Opens the live page with this variation forced on — works for drafts, records no data, and lasts 72 hours. Share it with the client for sign-off.</p>
    <label class="field"><span>Page URL</span><input type="url" id="pu" value="${esc(def)}"></label>
    <div id="pl"></div>
    <div class="row end"><button class="btn" data-close>Close</button><button class="btn primary" id="mk">Create link</button></div>`, (m) => {
    $("#mk", m).onclick = (e) => guarded(e.target, async () => {
      const r = await POST(`/api/experiments/${exp.id}/preview`, { variation_key: key, url: $("#pu", m).value });
      $("#pl", m).innerHTML = r.url ? `<pre>${esc(r.url)}</pre><div class="row"><button class="btn sm" id="cp">Copy</button><a class="btn sm" target="_blank" rel="noopener" href="${esc(r.url)}">Open ↗</a></div><p class="small muted">${esc(r.note)}</p>`
        : `<p>Token: <code>${esc(r.token)}</code> — append <code>?ll_preview=${esc(r.token)}</code> to any page URL.</p>`;
      const cp = $("#cp", m); if (cp) cp.onclick = () => copyText(r.url);
    });
  });
}

async function aiGenerate(exp, form, btn) {
  const fd = new FormData();
  const d = formData(form);
  for (const f of form.elements.images.files) fd.append("images", f);
  ["instructions", "page_url", "page_html", "variation_id", "target"].forEach((k) => d[k] && fd.append(k, d[k]));
  const out = $("#ai-out");
  await guarded(btn, async () => {
    out.innerHTML = `<p class="muted"><span class="spinner"></span> Claude is reading the design and the page…</p>`;
    let r;
    try { r = await api("POST", `/api/experiments/${exp.id}/ai/generate`, fd, true); }
    catch (e) { out.innerHTML = ""; throw e; }
    out.innerHTML = `<div class="card tight" style="margin-top:14px;background:var(--panel-2)">
      <b>Created “${esc(r.variation.name)}” — review below, preview, then approve.</b>
      <p>${esc(r.summary || "")}</p>
      ${r.notices.length ? `<div class="banner warn"><span class="ico">!</span><div>${r.notices.map(esc).join("<br>")}</div></div>` : ""}
      <div class="grid cols-2">
        <div><h3>QA checklist</h3><ul class="list-plain">${r.qa_checklist.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
        <div><h3>Risks</h3><ul class="list-plain">${r.risks.map((x) => `<li>${esc(x)}</li>`).join("") || "<li>None flagged</li>"}</ul></div>
      </div>
      ${r.suggested_goals.length ? `<h3>Suggested goals</h3><div class="row">${r.suggested_goals.map((g, i) =>
        `<button class="btn sm" data-sg="${i}">+ ${esc(g.name)} <span class="muted">(${esc(g.type)})</span></button>`).join("")}</div>` : ""}
    </div>`;
    $$("[data-sg]", out).forEach((b) => (b.onclick = () => guarded(b, async () => {
      const g = r.suggested_goals[b.dataset.sg];
      await POST(`/api/experiments/${exp.id}/goals`, { name: g.name, type: g.type, selector: g.selector, event_name: g.type === "custom" ? g.name : "" });
      b.disabled = true; b.textContent = "✓ added"; toast("Goal added");
    })));
    const fresh = await GET(`/api/experiments/${exp.id}`);
    $("#vars").innerHTML = fresh.variations.map((v) => variationCard(fresh, v)).join("");
    bindVariationCards(fresh);
    toast("Variation generated — review before approving");
  });
}

// --------------------------------------------------------------- MVT editor --
async function expFactors(exp, el) {
  const locked = exp.status !== "draft";
  let factors = JSON.parse(JSON.stringify(exp.factors || []));
  const combos = () => factors.reduce((a, f) => a * Math.max(1, f.levels.length), 1);
  function render() {
    el.innerHTML = `
      <div class="banner info"><span class="ico">i</span><div><strong>Full-factorial multivariate test</strong>
        Every combination of levels becomes a variation (currently <b>${combos()}</b>). Level 1 of each factor is the original page.
        Each combination needs its own sample, so keep it lean: ${combos() > 16 ? "<b>consider fewer levels — this will need a lot of traffic.</b>" : "this is a manageable size."}</div></div>
      ${locked ? `<div class="banner warn"><span class="ico">🔒</span><div>Factors are locked once the test launches. Duplicate the experiment to change them.</div></div>` : ""}
      <div id="factors">${factors.map((f, fi) => `
        <div class="var-card"><header><input type="text" value="${esc(f.name)}" data-fname="${fi}" style="max-width:280px" ${locked ? "disabled" : ""}>
          <span class="spacer"></span>${locked ? "" : `<button class="btn sm" data-addlevel="${fi}">+ Level</button><button class="btn sm danger" data-delfactor="${fi}">Remove factor</button>`}</header>
          <div class="body grid cols-2">${f.levels.map((l, li) => `<div class="card tight" style="margin:0">
            <div class="row"><input type="text" value="${esc(l.name)}" data-lname="${fi}.${li}" ${locked ? "disabled" : ""}>
              ${li === 0 ? '<span class="badge">original</span>' : locked ? "" : `<button class="btn sm danger" data-dellevel="${fi}.${li}">×</button>`}</div>
            ${li === 0 ? '<p class="small muted">Leave empty: this is the current page.</p>' : `
            <label class="field" style="margin-top:8px"><span>CSS</span><textarea class="code" style="min-height:80px" data-lcss="${fi}.${li}" ${locked ? "disabled" : ""}>${esc(l.css || "")}</textarea></label>
            <label class="field"><span>JS</span><textarea class="code" style="min-height:80px" data-ljs="${fi}.${li}" ${locked ? "disabled" : ""}>${esc(l.js || "")}</textarea></label>`}
          </div>`).join("")}</div></div>`).join("")}</div>
      ${locked ? "" : `<div class="row"><button class="btn" id="addf">+ Factor</button><button class="btn primary" id="savef">Save & regenerate combinations</button></div>`}
      <h2 style="margin-top:24px">Combinations</h2>
      <div class="card table-wrap" style="padding:0"><table><thead><tr><th>Key</th><th>Combination</th><th class="num">Weight</th><th></th></tr></thead><tbody>
        ${exp.variations.map((v) => `<tr class="${v.is_control ? "control" : ""}"><td><code>${esc(v.key)}</code></td><td>${esc(v.name)}</td><td class="num">${v.weight}</td>
          <td><button class="btn sm" data-preview="${esc(v.key)}">Preview</button></td></tr>`).join("")}</tbody></table></div>`;
    if (locked) { $$("[data-preview]").forEach((b) => (b.onclick = () => previewModal(exp, b.dataset.preview))); return; }
    const sync = () => {
      $$("[data-fname]").forEach((i) => (factors[i.dataset.fname].name = i.value));
      $$("[data-lname]").forEach((i) => { const [f, l] = i.dataset.lname.split("."); factors[f].levels[l].name = i.value; });
      $$("[data-lcss]").forEach((i) => { const [f, l] = i.dataset.lcss.split("."); factors[f].levels[l].css = i.value; });
      $$("[data-ljs]").forEach((i) => { const [f, l] = i.dataset.ljs.split("."); factors[f].levels[l].js = i.value; });
    };
    $$("[data-addlevel]").forEach((b) => (b.onclick = () => { sync(); const f = factors[b.dataset.addlevel]; f.levels.push({ name: `Level ${String.fromCharCode(65 + f.levels.length)}` }); render(); }));
    $$("[data-dellevel]").forEach((b) => (b.onclick = () => { sync(); const [f, l] = b.dataset.dellevel.split("."); factors[f].levels.splice(l, 1); render(); }));
    $$("[data-delfactor]").forEach((b) => (b.onclick = () => { sync(); factors.splice(b.dataset.delfactor, 1); render(); }));
    $("#addf").onclick = () => { sync(); factors.push({ name: `Factor ${factors.length + 1}`, levels: [{ name: "Original" }, { name: "Variant B" }] }); render(); };
    $("#savef").onclick = (e) => guarded(e.target, async () => { sync(); exp = await PUT(`/api/experiments/${exp.id}/factors`, { factors }); factors = exp.factors; toast(`Saved — ${exp.variations.length} combinations`); render(); });
    $$("[data-preview]").forEach((b) => (b.onclick = () => previewModal(exp, b.dataset.preview)));
  }
  render();
}

// ------------------------------------------------------------------ goals --
async function expGoals(exp, el, site) {
  el.innerHTML = `
    <div class="grid cols-2">
      <div class="card"><h2>Goals</h2>
        ${exp.goals.length ? `<table><thead><tr><th>Primary</th><th>Goal</th><th>Type</th><th></th></tr></thead><tbody>
          ${exp.goals.map((g) => `<tr><td><input type="radio" name="primary" value="${g.id}" ${g.is_primary ? "checked" : ""} aria-label="Primary goal"></td>
            <td><b>${esc(g.name)}</b><div class="small muted">${g.selector ? `<code>${esc(g.selector)}</code>` : ""}${g.event_name ? `event <code>${esc(g.event_name)}</code>` : ""}
              ${g.threshold ? ` · ≥ ${g.threshold}${g.type === "scroll_depth" ? "%" : "s"}` : ""}${(g.url_rules || []).length ? ` · on ${esc(g.url_rules.map((r) => r.value).join(", "))}` : ""}</div></td>
            <td>${GOAL_LABEL[g.type]}</td><td><button class="btn sm danger" data-delgoal="${g.id}">×</button></td></tr>`).join("")}</tbody></table>
          <p class="small muted">The primary goal decides the winner. Secondary goals are guardrails and insight.</p>` :
          `<p class="muted">No goals yet. Add at least one — the first becomes primary.</p>`}
      </div>
      <div class="card"><h2>Add goal</h2>
        <form id="gf">
          <div class="grid cols-2">
            <label class="field"><span>Name</span><input type="text" name="name" required placeholder="Clicked 'Start trial'"></label>
            <label class="field"><span>Type</span><select name="type" id="gtype">${Object.entries(GOAL_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
          </div>
          <label class="field" data-show="click form_submit"><span>CSS selector(s)</span><input type="text" name="selector" placeholder="#signup, .hero .cta, a[href*='pricing']">
            <div class="help">Comma-separate to count clicks on several elements as one goal. Or use the picker →</div></label>
          <label class="field" data-show="custom revenue"><span>Event name</span><input type="text" name="event_name" placeholder="purchase">
            <div class="help">Fire with <code>liftlab.push(['track', 'name'])</code> or <code>liftlab.push(['revenue', 49.99, 'purchase'])</code>.</div></label>
          <label class="field" data-show="scroll_depth time_on_page"><span>Threshold</span><input type="number" name="threshold" placeholder="50 (% scrolled) or 30 (seconds)"></label>
          <label class="field" data-show="pageview click form_submit scroll_depth time_on_page engagement"><span>Only on URLs containing</span><input type="text" name="url" placeholder="/thank-you (optional for click goals)"></label>
          <button class="btn primary">Add goal</button>
        </form></div>
      <div class="card"><h2>🎯 Pick elements on the live site</h2>
        <p class="sub">Opens the page with a point-and-click picker (snippet must be installed). Click every element you want to track, then come back here.</p>
        <div class="row"><input type="url" id="pick-url" placeholder="https://…" value="${esc((exp.url_rules.find((r) => (r.value || "").startsWith("http")) || {}).value || "")}" style="flex:1;min-width:220px">
          <button class="btn" id="pick">Open picker</button></div>
        <div id="picked"></div></div>
    </div>`;
  const showFor = () => { const t = $("#gtype").value; $$("[data-show]").forEach((x) => (x.hidden = !x.dataset.show.split(" ").includes(t))); };
  $("#gtype").onchange = showFor; showFor();
  $("#gf").onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    const body = { name: d.name, type: d.type, selector: d.selector || "", event_name: d.event_name || "", threshold: d.threshold || 0,
      url_rules: d.url ? [{ type: "contains", value: d.url }] : [] };
    if (d.type === "pageview" && !d.url) return toast("Page-view goals need a URL", true);
    await guarded(e.submitter, async () => { await POST(`/api/experiments/${exp.id}/goals`, body); toast("Goal added"); route(); });
  };
  $$("input[name=primary]").forEach((r) => (r.onchange = async () => { await PATCH(`/api/goals/${r.value}`, { is_primary: true }); toast("Primary goal updated"); }));
  $$("[data-delgoal]").forEach((b) => (b.onclick = () => guarded(b, async () => { if (confirm("Delete goal and its data?")) { await DEL(`/api/goals/${b.dataset.delgoal}`); route(); } })));
  $("#pick").onclick = (e) => guarded(e.target, async () => {
    const r = await POST(`/api/sites/${site.id}/picker`, { url: $("#pick-url").value });
    window.open(r.open_url, "_blank");
    pollPicker(exp, r.token);
  });
}

function pollPicker(exp, token) {
  const box = $("#picked");
  let stopped = false;
  const tick = async () => {
    if (stopped || !document.body.contains(box)) return;
    try {
      const s = await GET(`/api/picker/${token}`);
      box.innerHTML = s.selections.length ? `<h3>Picked (${s.selections.length})</h3>
        ${s.selections.map((x, i) => `<label class="checks" style="margin:4px 0"><input type="checkbox" checked data-pi="${i}"> <code class="small">${esc(x.selector)}</code> <span class="small muted">${esc(x.text)}</span></label>`).join("")}
        <div class="row" style="margin-top:8px"><button class="btn primary" id="mkgoals">Create click goals</button><button class="btn" id="stoppoll">Stop</button></div>`
        : `<p class="muted"><span class="spinner"></span> Waiting for clicks in the other tab…</p>`;
      const mk = $("#mkgoals");
      if (mk) mk.onclick = () => guarded(mk, async () => {
        const els = $$("[data-pi]", box).filter((c) => c.checked).map((c) => s.selections[c.dataset.pi]);
        const created = await POST(`/api/experiments/${exp.id}/goals/bulk-click`, { elements: els });
        stopped = true; toast(`${created.length} click goals created`); route();
      });
      const sp = $("#stoppoll"); if (sp) sp.onclick = () => (stopped = true);
    } catch (e) { toast(e.message, true); stopped = true; }
    if (!stopped) setTimeout(tick, 2000);
  };
  tick();
}

// -------------------------------------------------------------- targeting --
async function expTargeting(exp, el) {
  const a = exp.audience || {};
  let rules = (exp.url_rules || []).slice();
  const ruleRow = (r, i) => `<div class="row" style="margin-bottom:6px" data-rule="${i}">
    <select data-k="include" style="width:auto"><option value="1" ${r.include !== false ? "selected" : ""}>Include</option><option value="0" ${r.include === false ? "selected" : ""}>Exclude</option></select>
    <select data-k="type" style="width:auto">${["simple", "exact", "contains", "starts_with", "regex", "all"].map((t) => `<option ${r.type === t ? "selected" : ""}>${t}</option>`).join("")}</select>
    <input type="text" data-k="value" value="${esc(r.value)}" style="flex:1;min-width:200px" placeholder="https://acme.com/pricing">
    <button type="button" class="btn sm danger" data-delrule="${i}">×</button></div>`;
  const kv = (list, k1, k2) => (list || []).map((x) => (x[k2] ? `${x[k1]}=${x[k2]}` : x[k1])).join("\n");
  el.innerHTML = `
    <form id="tf" class="grid cols-2">
      <div class="card"><h2>Pages</h2>
        <div id="rules">${rules.map(ruleRow).join("")}</div>
        <button type="button" class="btn sm" id="addrule">+ URL rule</button>
        <p class="small muted">"simple" ignores protocol, www, query string and trailing slash. Visitors must match an include rule and no exclude rule.</p>
        <label class="field" style="margin-top:12px"><span>Activation</span><select name="activation">
          <option value="immediate" ${exp.activation === "immediate" ? "selected" : ""}>On page load</option>
          <option value="spa" ${exp.activation === "spa" ? "selected" : ""}>Page load + single-page-app route changes</option>
          <option value="manual" ${exp.activation === "manual" ? "selected" : ""}>Manual — liftlab.push(['activate', 'exp${exp.id}'])</option></select></label>
      </div>
      <div class="card"><h2>Traffic</h2>
        <label class="field"><span>Traffic allocation: <b id="tpv">${exp.traffic_percent}%</b> of eligible visitors enter the test</span>
          <input type="range" name="traffic_percent" min="1" max="100" value="${exp.traffic_percent}" oninput="document.getElementById('tpv').textContent=this.value+'%'"></label>
        <label class="field"><span>Mutual exclusion group</span><input type="text" name="exclusion_group" value="${esc(exp.exclusion_group)}" placeholder="checkout">
          <div class="help">Running experiments in the same group never share a visitor — avoids interaction effects between tests on the same page.</div></label>
      </div>
      <div class="card"><h2>Audience</h2>
        <label class="field"><span>Devices</span><div class="checks">${["desktop", "mobile", "tablet"].map((d) => `<label><input type="checkbox" data-group="1" name="devices" value="${d}" ${(a.devices || []).includes(d) ? "checked" : ""}> ${d}</label>`).join("")}</div></label>
        <label class="field"><span>Browsers</span><div class="checks">${["chrome", "safari", "firefox", "edge", "opera", "other"].map((d) => `<label><input type="checkbox" data-group="1" name="browsers" value="${d}" ${(a.browsers || []).includes(d) ? "checked" : ""}> ${d}</label>`).join("")}</div></label>
        <label class="field"><span>Visitors</span><select name="visitor"><option value="">All</option><option value="new" ${a.visitor === "new" ? "selected" : ""}>New only</option><option value="returning" ${a.visitor === "returning" ? "selected" : ""}>Returning only</option></select></label>
        <div class="grid cols-2">
          <label class="field"><span>Countries (ISO codes)</span><input type="text" name="countries" value="${esc((a.countries || []).join(", "))}" placeholder="US, CA"><div class="help">Needs a CDN country header (Cloudflare, CloudFront, Vercel…).</div></label>
          <label class="field"><span>Languages</span><input type="text" name="languages" value="${esc((a.languages || []).join(", "))}" placeholder="en, fr"></label>
          <label class="field"><span>Min viewport width</span><input type="number" name="min_width" value="${a.minWidth ?? a.min_width ?? ""}"></label>
          <label class="field"><span>Max viewport width</span><input type="number" name="max_width" value="${a.maxWidth ?? a.max_width ?? ""}"></label>
        </div>
      </div>
      <div class="card"><h2>Advanced conditions</h2>
        <label class="field"><span>Query parameters (one per line, key or key=value)</span><textarea name="query" placeholder="utm_source=google">${esc(kv(a.query, "key", "value"))}</textarea></label>
        <label class="field"><span>Cookies (one per line, name or name=value)</span><textarea name="cookies" placeholder="plan=free">${esc(kv(a.cookies, "name", "value"))}</textarea></label>
        <label class="field"><span>Referrer contains</span><input type="text" name="referrer_contains" value="${esc(a.referrerContains ?? a.referrer_contains ?? "")}"></label>
        <label class="field"><span>Custom JS condition</span><input type="text" name="custom_js" class="code" value="${esc(a.customJs ?? a.custom_js ?? "")}" placeholder="window.dataLayer && dataLayer.some(e => e.userType === 'trial')"></label>
      </div>
      <div><button class="btn primary">Save targeting</button></div>
    </form>`;
  const rebind = () => {
    $$("[data-delrule]").forEach((b) => (b.onclick = () => { readRules(); rules.splice(b.dataset.delrule, 1); $("#rules").innerHTML = rules.map(ruleRow).join(""); rebind(); }));
  };
  const readRules = () => { rules = $$("[data-rule]").map((r) => ({ include: $("[data-k=include]", r).value === "1", type: $("[data-k=type]", r).value, value: $("[data-k=value]", r).value })); };
  $("#addrule").onclick = () => { readRules(); rules.push({ type: "contains", value: "", include: true }); $("#rules").innerHTML = rules.map(ruleRow).join(""); rebind(); };
  rebind();
  const lines = (s, k1, k2) => s.split("\n").map((x) => x.trim()).filter(Boolean).map((x) => { const [a1, ...rest] = x.split("="); return { [k1]: a1.trim(), [k2]: rest.join("=").trim() }; });
  $("#tf").onsubmit = async (e) => {
    e.preventDefault();
    readRules();
    const d = formData(e.target);
    const csv = (s) => s.split(/[\s,]+/).filter(Boolean);
    const audience = { devices: d.devices, browsers: d.browsers, visitor: d.visitor, countries: csv(d.countries).map((c) => c.toUpperCase()),
      languages: csv(d.languages).map((c) => c.toLowerCase()), min_width: d.min_width, max_width: d.max_width,
      query: lines(d.query, "key", "value"), cookies: lines(d.cookies, "name", "value"), referrer_contains: d.referrer_contains, custom_js: d.custom_js };
    await guarded(e.submitter, async () => {
      await PATCH(`/api/experiments/${exp.id}`, { url_rules: rules.filter((r) => r.value || r.type === "all"), audience,
        traffic_percent: Number(d.traffic_percent), exclusion_group: d.exclusion_group, activation: d.activation });
      toast("Targeting saved");
    });
  };
}

// --------------------------------------------------------------- settings --
async function expSettings(exp, el) {
  const s = Object.assign({ confidence: 0.95, power: 0.8, mde: 0.1, min_runtime_days: 7, min_conversions: 25, stats_engine: "sequential", correction: "holm", daily_visitors: "" }, exp.settings || {});
  el.innerHTML = `
    <form id="sf" class="grid cols-2">
      <div class="card"><h2>Hypothesis</h2>
        <label class="field"><span>Name</span><input type="text" name="name" value="${esc(exp.name)}"></label>
        <label class="field"><span>Hypothesis</span><textarea name="hypothesis">${esc(exp.hypothesis)}</textarea></label>
        <label class="field"><span>Notes</span><textarea name="description">${esc(exp.description)}</textarea></label></div>
      <div class="card"><h2>Statistics</h2>
        <label class="field"><span>Engine</span><select name="stats_engine">
          <option value="sequential" ${s.stats_engine === "sequential" ? "selected" : ""}>Sequential (always-valid, safe to peek) — recommended</option>
          <option value="frequentist" ${s.stats_engine === "frequentist" ? "selected" : ""}>Fixed-horizon frequentist (decide only at planned sample)</option>
          <option value="bayesian" ${s.stats_engine === "bayesian" ? "selected" : ""}>Bayesian (probability to beat control)</option></select></label>
        <div class="grid cols-2">
          <label class="field"><span>Confidence threshold</span><select name="confidence">${[0.8, 0.9, 0.95, 0.99].map((c) => `<option value="${c}" ${+s.confidence === c ? "selected" : ""}>${c * 100}%</option>`).join("")}</select></label>
          <label class="field"><span>Statistical power</span><select name="power">${[0.8, 0.85, 0.9].map((c) => `<option value="${c}" ${+s.power === c ? "selected" : ""}>${c * 100}%</option>`).join("")}</select></label>
          <label class="field"><span>Minimum detectable effect (relative %)</span><input type="number" name="mde_pct" value="${+s.mde * 100}" min="1" step="0.5"></label>
          <label class="field"><span>Minimum runtime (days)</span><input type="number" name="min_runtime_days" value="${s.min_runtime_days}" min="1"></label>
          <label class="field"><span>Min conversions per variation</span><input type="number" name="min_conversions" value="${s.min_conversions}" min="1"></label>
          <label class="field"><span>Multiple-comparison correction</span><select name="correction"><option value="holm" ${s.correction === "holm" ? "selected" : ""}>Holm-Bonferroni</option><option value="none" ${s.correction === "none" ? "selected" : ""}>None</option></select></label>
        </div></div>
      <div class="card"><h2>Allocation</h2>
        <label class="field"><span>Traffic allocation strategy</span><select name="allocation">
          <option value="fixed" ${exp.allocation === "fixed" ? "selected" : ""}>Fixed split (classic experiment — use to learn)</option>
          <option value="bandit" ${exp.allocation === "bandit" ? "selected" : ""}>Multi-armed bandit (Thompson sampling — use to earn)</option></select>
          <div class="help">Bandits shift traffic to the leader hourly to maximise conversions during the test, at the cost of slower, less clean inference. Good for short promos and headlines.</div></label></div>
      <div class="card"><h2>Duration planner</h2>
        <div class="grid cols-2">
          <label class="field"><span>Expected baseline conv. rate (%)</span><input type="number" id="pl-base" step="0.01" placeholder="3.5"></label>
          <label class="field"><span>Daily visitors to these pages</span><input type="number" name="daily_visitors" id="pl-daily" value="${s.daily_visitors ?? ""}"></label></div>
        <div id="plan" class="small"></div></div>
      <div><button class="btn primary">Save settings</button></div>
    </form>`;
  const plan = async () => {
    const base = parseFloat($("#pl-base").value) / 100, daily = parseFloat($("#pl-daily").value);
    if (!(base > 0) || !(daily > 0)) { $("#plan").innerHTML = '<span class="muted">Enter a baseline and daily traffic to estimate duration.</span>'; return; }
    try {
      const p = await POST("/api/tools/sample-size", { baseline_rate: base, mde: Number($("[name=mde_pct]").value) / 100, daily_visitors: daily,
        variations: exp.variations.length, traffic_percent: exp.traffic_percent, confidence: Number($("[name=confidence]").value),
        power: Number($("[name=power]").value), correction: $("[name=correction]").value === "holm" });
      $("#plan").innerHTML = p.per_variant ? `<p><b>${num(p.per_variant)}</b> visitors per variation · <b>${num(p.total)}</b> total ·
        about <b>${p.days} days</b> (run <b>${p.recommended_days} days</b> to cover full weeks).</p>
        <p class="muted">Detectable lift by duration: ${p.mde_by_duration.map((m) => `${m.weeks}w → ${m.mde ? pct(m.mde, 1) : "—"}`).join(" · ")}</p>` : "Not computable for these inputs.";
    } catch (e) { $("#plan").textContent = e.message; }
  };
  ["#pl-base", "#pl-daily", "[name=mde_pct]", "[name=confidence]", "[name=power]", "[name=correction]"].forEach((s2) => ($(s2).oninput = plan));
  plan();
  $("#sf").onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    await guarded(e.submitter, async () => {
      await PATCH(`/api/experiments/${exp.id}`, { name: d.name, hypothesis: d.hypothesis, description: d.description, allocation: d.allocation,
        settings: { stats_engine: d.stats_engine, confidence: Number(d.confidence), power: Number(d.power), mde: d.mde_pct / 100,
          min_runtime_days: d.min_runtime_days, min_conversions: d.min_conversions, correction: d.correction, daily_visitors: d.daily_visitors } });
      toast("Settings saved");
    });
  };
}

// ---------------------------------------------------------------- journey --
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];

/** Points for one variant across the funnel, in the chosen mode ("cum" = from qualifying, "step" = from previous step). */
function liftSeries(r, v, mode, control) {
  return r.funnel.map((st, k) => {
    const c = st.variations.find((x) => x.variation_id === v.id) || {};
    const ctl = st.variations.find((x) => x.variation_id === control.id) || {};
    const step = mode === "step";
    return {
      k, step: st.name, lift: step ? c.step_lift : c.lift, ci: (step ? c.step_lift_ci : c.lift_ci) || [null, null],
      sig: !!(step ? c.step_significant : c.significant), p: step ? c.step_p_adjusted : c.p_adjusted,
      rate: step ? c.step_rate : c.rate, ctlRate: step ? ctl.step_rate : ctl.rate, reached: c.reached, ctlReached: ctl.reached,
    };
  });
}

function niceTicks(lo, hi, n = 5) {
  const span = hi - lo || 1;
  const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
  const out = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(+t.toFixed(10));
  return out;
}

/** SVG lift-by-step chart. series: [{ name, color, points }]; all panels of a small-multiple share yDomain. */
function liftSvg(series, steps, yDomain, { height = 300, directLabels = true, compact = false } = {}) {
  const W = compact ? 460 : 800, H = height;
  const m = { l: 52, r: directLabels ? 170 : 16, t: 14, b: compact ? 40 : 48 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const [y0, y1] = yDomain;
  const y = (v) => m.t + ih - ((v - y0) / (y1 - y0)) * ih;
  const band = iw / Math.max(1, steps.length);
  const dodge = series.length > 1 ? Math.min(14, band / (series.length + 2)) : 0;
  const x = (k, si) => m.l + band * (k + 0.5) + (si - (series.length - 1) / 2) * dodge;
  const clamp = (v) => Math.max(y0, Math.min(y1, v));
  const ticks = niceTicks(y0, y1, compact ? 4 : 5);
  const wrap = (s, max) => {
    const words = String(s).split(/\s+/); const lines = [""];
    for (const w of words) { if ((lines[lines.length - 1] + " " + w).trim().length > max && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = (lines[lines.length - 1] + " " + w).trim(); }
    return lines.slice(0, 2);
  };
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Lift versus control at each funnel step">`;
  svg += `<g class="grid">${ticks.map((t) => `<line x1="${m.l}" x2="${m.l + iw}" y1="${y(t)}" y2="${y(t)}"/>`).join("")}</g>`;
  svg += `<g class="axis">${ticks.map((t) => `<text x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${t > 0 ? "+" : ""}${Math.round(t * 100)}%</text>`).join("")}</g>`;
  svg += `<line class="zero" x1="${m.l}" x2="${m.l + iw}" y1="${y(0)}" y2="${y(0)}"/>`;
  svg += `<text class="zero-label" x="${m.l + iw + 6}" y="${y(0) + 4}">${directLabels ? "Control" : ""}</text>`;
  const maxChars = Math.max(8, Math.floor(band / 6.5));
  svg += steps.map((s, k) => wrap(`${k + 1}. ${s}`, maxChars).map((line, li) =>
    `<text class="xlab" x="${m.l + band * (k + 0.5)}" y="${m.t + ih + 16 + li * 13}" text-anchor="middle">${esc(line)}</text>`).join("")).join("");
  series.forEach((s, si) => {
    const pts = s.points.filter((p) => p.lift != null);
    if (pts.length > 1) svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" points="${pts.map((p) => `${x(p.k, si)},${y(clamp(p.lift))}`).join(" ")}"/>`;
    pts.forEach((p) => {
      if (p.ci[0] != null && p.ci[1] != null) {
        const a = y(clamp(p.ci[0])), b = y(clamp(p.ci[1])), cx = x(p.k, si);
        svg += `<line x1="${cx}" x2="${cx}" y1="${a}" y2="${b}" stroke="${s.color}" stroke-width="2" stroke-linecap="round" opacity=".55"/>`;
      }
    });
  });
  // Markers on top of every series' lines (2px surface ring), with an oversized hover/focus target each.
  series.forEach((s, si) => s.points.filter((p) => p.lift != null).forEach((p) => {
    const cx = x(p.k, si), cy = y(clamp(p.lift));
    const tip = [`<b>${esc(s.name)} · ${esc(p.step)}</b>`, `Lift vs control: <b style="display:inline">${signedPct(p.lift)}</b>`,
      p.ci[0] != null ? `Interval: ${signedPct(p.ci[0])} to ${signedPct(p.ci[1])}` : "Interval: not enough data",
      `Rate: ${pct(p.rate, 1)} vs control ${pct(p.ctlRate, 1)}`, `Reached: ${num(p.reached)} vs control ${num(p.ctlReached)}`,
      p.p != null ? `p = ${p.p < 0.001 ? "<0.001" : p.p.toFixed(3)}${p.sig ? " · significant" : " · not significant"}` : ""].filter(Boolean).join("<br>");
    svg += p.sig
      ? `<circle class="pt" cx="${cx}" cy="${cy}" r="5.5" style="fill:${s.color}"/>`
      : `<circle class="pt hollow" cx="${cx}" cy="${cy}" r="7" style="fill:var(--panel);stroke:var(--panel);stroke-width:2"/><circle cx="${cx}" cy="${cy}" r="4.75" style="fill:var(--panel);stroke:${s.color};stroke-width:2.5"/>`;
    svg += `<circle class="hit" cx="${cx}" cy="${cy}" r="13" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(`${s.name}, ${p.step}: ${signedPct(p.lift)} versus control${p.sig ? ", significant" : ""}`)}"/>`;
    svg += `<circle class="ring" cx="${cx}" cy="${cy}" r="9"/>`;
  }));
  if (directLabels) {
    // Name each series at its last point; nudge labels apart so they never overlap.
    const ends = series.map((s, si) => {
      const last = [...s.points].reverse().find((p) => p.lift != null);
      return last ? { s, y: y(clamp(last.lift)), x: x(last.k, si) } : null;
    }).filter(Boolean).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    const lx = m.l + iw + 12;
    svg += ends.map((e) => `<line x1="${e.x + 8}" x2="${lx - 3}" y1="${y(clamp(e.s.points.filter((p) => p.lift != null).slice(-1)[0].lift))}" y2="${e.y}" stroke="${e.s.color}" stroke-width="1.5" opacity=".6"/>
      <text class="dlabel" x="${lx}" y="${e.y + 4}">${esc(e.s.name.length > 22 ? e.s.name.slice(0, 21) + "…" : e.s.name)}</text>`).join("");
  }
  return svg + "</svg>";
}

function renderLiftViz(box, r, exp, mode) {
  const control = exp.variations.find((v) => v.is_control) || exp.variations[0];
  const variants = exp.variations.filter((v) => v.id !== control.id);
  const steps = r.funnel.map((s) => s.name);
  const all = variants.map((v, i) => ({ name: v.name, color: SERIES[i % 3], points: liftSeries(r, v, mode, control) }));
  const vals = all.flatMap((s) => s.points.flatMap((p) => [p.lift, p.ci[0], p.ci[1]])).filter((v) => v != null && isFinite(v));
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  lo = Math.max(lo, -1); hi = Math.min(hi, 3); // keep extreme intervals from flattening everything else
  const pad = (hi - lo) * 0.1 || 0.1;
  const domain = [lo - pad, hi + pad];
  const legend = `<div class="liftviz-legend">${variants.length <= 3 ? all.map((s) => `<span><span class="sw" style="background:${s.color}"></span>${esc(s.name)}</span>`).join("") : ""}
    <span><span class="dot fill"></span>significant</span><span><span class="dot"></span>not significant</span>
    <span class="muted">bars = ${pct(r.interval_confidence, 1)} interval${variants.length > 1 && (exp.settings || {}).correction !== "none" ? " (adjusted for comparing several variants)" : ""} · dashed line = control</span></div>`;
  if (variants.length <= 3) {
    box.innerHTML = legend + `<div class="liftviz-scroll"><div class="liftviz">${liftSvg(all, steps, domain)}</div></div>`;
  } else {
    // More than three variants: one small panel each, same scale, instead of more colours.
    box.innerHTML = legend + `<div class="liftviz-multi">${all.map((s) => `<div class="liftviz"><h3>${esc(s.name)}</h3>${liftSvg([{ ...s, color: SERIES[0] }], steps, domain, { height: 220, directLabels: false, compact: true })}</div>`).join("")}</div>`;
  }
  const tip = document.createElement("div");
  tip.className = "liftviz-tip"; tip.hidden = true; tip.setAttribute("role", "status");
  box.style.position = "relative"; box.appendChild(tip);
  const show = (el) => {
    tip.innerHTML = el.dataset.tip; tip.hidden = false;
    const br = box.getBoundingClientRect(), er = el.getBoundingClientRect();
    let left = er.left - br.left + er.width / 2 + 12, top = er.top - br.top - 10;
    if (left + 260 > br.width) left = er.left - br.left - 12 - Math.min(260, tip.offsetWidth);
    tip.style.left = Math.max(0, left) + "px"; tip.style.top = Math.max(0, top) + "px";
  };
  $$(".hit", box).forEach((el) => {
    el.addEventListener("mouseenter", () => show(el)); el.addEventListener("focus", () => show(el));
    el.addEventListener("mouseleave", () => (tip.hidden = true)); el.addEventListener("blur", () => (tip.hidden = true));
  });
}

const STEP_TYPES = [["url", "Page URL contains"], ["event", "Custom event named"], ["goal", "Goal"], ["exit", "Left to site containing"]];

async function expJourney(exp, el, site) {
  if (exp.status === "draft") {
    el.innerHTML = `<div class="card empty"><div class="big">🧭</div><p>Once the test is live, this shows where visitors went after they qualified: next pages, paths through your funnel (across your own domains), and which other sites they left for.</p></div>`;
    return;
  }
  const r = await GET(`/api/experiments/${exp.id}/journey`);
  const vcols = exp.variations.map((v) => `<th class="num">${esc(v.name)}</th>`).join("");
  const bar = (share) => `<div class="share"><span style="width:${Math.min(100, Math.round(share * 100))}%"></span></div>`;
  const shareTable = (rows, label, empty) => rows.length ? `<div class="table-wrap"><table><thead><tr><th>${label}</th>${vcols}</tr></thead><tbody>
      ${rows.map((row) => `<tr><td class="journey-key">${esc(row.key)}</td>${row.variations.map((c) => `<td class="num">${pct(c.share, 1)}${bar(c.share)}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div>` : `<p class="muted">${empty}</p>`;
  const funnel = (exp.settings && exp.settings.funnel) || [];
  const goalOpts = (sel) => exp.goals.map((g) => `<option value="${g.id}" ${String(g.id) === String(sel) ? "selected" : ""}>${esc(g.name)}</option>`).join("");
  const stepRow = (s = { type: "url", name: "", value: "" }) => `<div class="funnel-step row">
      <input type="text" data-k="name" placeholder="Step name (e.g. Quote form)" value="${esc(s.name)}">
      <select data-k="type">${STEP_TYPES.map(([k, l]) => `<option value="${k}" ${s.type === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      ${s.type === "goal" ? `<select data-k="value">${goalOpts(s.value)}</select>` : `<input type="text" data-k="value" placeholder="${s.type === "event" ? "deal_won" : s.type === "exit" ? "partner.com" : "/quote"}" value="${esc(s.value)}">`}
      <button type="button" class="btn sm" data-rm title="Remove step" aria-label="Remove step">✕</button></div>`;
  const ctrl = r.summary.find((s) => s.is_control) || r.summary[0];
  el.innerHTML = `
    <div class="card">
      <h2>After qualifying</h2>
      <p class="sub">What each visitor did next, in the ${r.window_days} days after they first saw the test. Pages are counted on any domain that runs the snippet${r.main_host ? ` (pages on ${esc(r.main_host)} are shown without the domain)` : ""}.</p>
      <div class="table-wrap"><table><thead><tr><th>Variation</th><th class="num">Qualified</th><th class="num">Went to another page</th><th class="num">Left for another site</th><th class="num">Nothing further</th><th class="num">Pages after</th></tr></thead><tbody>
        ${r.summary.map((s) => `<tr><td>${esc(s.name)}${s.is_control ? ' <span class="tag">control</span>' : ""}</td><td class="num">${num(s.exposed)}</td>
          <td class="num">${pct(s.continued_rate, 1)}</td><td class="num">${pct(s.exited_rate, 1)}</td><td class="num">${pct(s.no_activity_rate, 1)}</td>
          <td class="num">${s.pages_per_visitor.toFixed(2)}${s !== ctrl && ctrl.pages_per_visitor ? ` <span class="${s.pages_per_visitor >= ctrl.pages_per_visitor ? "pos" : "neg"} small">${signedPct(s.pages_per_visitor / ctrl.pages_per_visitor - 1)}</span>` : ""}</td></tr>`).join("")}
      </tbody></table></div>
      ${r.truncated ? `<p class="small muted">Very large test: only the first 500,000 events were analysed. Use the journeys export for everything.</p>` : ""}
    </div>

    <div class="card">
      <h2>Funnel</h2>
      <p class="sub">Define the steps of your sales funnel in order. A visitor reaches a step only after reaching the ones before it. Steps can be pages on any of your domains, events your site or CRM sends, goals, or leaving for a partner site.</p>
      ${r.funnel.length && exp.variations.length > 1 ? `<div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;margin:6px 0 2px">
        <h3 style="margin:0">Lift vs control at each step</h3>
        <div class="seg-toggle" role="group" aria-label="Lift measured">
          <button type="button" data-liftmode="cum" aria-pressed="true">From qualifying</button>
          <button type="button" data-liftmode="step" aria-pressed="false">Step to step</button></div></div>
        <p class="small muted" id="liftmode-help"></p>
        <div id="liftviz"></div>` : ""}
      ${r.funnel.length ? `<div class="table-wrap"><table><thead><tr><th>Step</th>${exp.variations.map((v) => `<th class="num">${esc(v.name)}</th>`).join("")}</tr></thead><tbody>
        <tr><td>Qualified for the test</td>${r.summary.map((s) => `<td class="num">${num(s.exposed)}<div class="small muted">100%</div></td>`).join("")}</tr>
        ${r.funnel.map((st, i) => `<tr><td><b>${i + 1}. ${esc(st.name)}</b><div class="small muted">${esc((STEP_TYPES.find(([k]) => k === st.type) || [])[1] || "")} ${esc(st.type === "goal" ? (exp.goals.find((g) => String(g.id) === st.value) || {}).name || st.value : st.value)}</div></td>
          ${st.variations.map((c) => `<td class="num">${pct(c.rate, 1)}${bar(c.rate)}<div class="small muted">${num(c.reached)} · ${pct(c.step_rate, 0)} of previous</div>
            ${c.lift !== undefined ? `<div class="small ${c.significant ? (c.lift > 0 ? "pos" : "neg") : "muted"}">${signedPct(c.lift)} vs control${c.significant ? " ✓" : ""}${c.p_adjusted != null ? ` · p=${c.p_adjusted < 0.001 ? "<0.001" : c.p_adjusted.toFixed(3)}` : ""}</div>
            <div class="small ${c.step_significant ? (c.step_lift > 0 ? "pos" : "neg") : "muted"}">step to step ${signedPct(c.step_lift)}${c.step_significant ? " ✓" : ""}</div>` : ""}</td>`).join("")}</tr>`).join("")}
      </tbody></table></div>
      <p class="small muted">✓ = significant at ${pct((exp.settings || {}).confidence || 0.95, 0)} confidence (fixed-horizon test${(exp.settings || {}).correction === "none" ? "" : ", Holm-corrected"}). Treat funnel steps that aren't your primary goal as supporting evidence.</p>` : ""}
      <form id="funnel-form">
        <div id="funnel-steps">${(funnel.length ? funnel : [{ type: "url", name: "", value: "" }]).map(stepRow).join("")}</div>
        <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn sm" id="add-step">+ Add step</button>
          <label class="small row" style="gap:6px">Count activity for <input type="number" id="jw" min="1" max="90" value="${r.window_days}" style="width:70px"> days after qualifying</label>
          <button class="btn primary sm">Save funnel</button>
        </div>
      </form>
    </div>

    <div class="grid cols-2">
      <div class="card"><h2>Next step</h2><p class="sub">The first thing visitors did after qualifying.</p>${shareTable(r.next_steps, "Went to", "No activity yet.")}</div>
      <div class="card"><h2>Domains reached</h2><p class="sub">Your own sites visited after qualifying (funnel domains appear here once visitors are handed off).</p>${shareTable(r.domains, "Domain", "No pages after qualifying yet.")}</div>
    </div>
    <div class="card"><h2>Top paths</h2><p class="sub">The first three steps after qualifying. ↗ means they left for another site.</p>${shareTable(r.paths, "Path", "No paths yet.")}</div>
    <div class="card"><h2>Left for other sites</h2><p class="sub">Links clicked to sites you don't run (domain only; the snippet can't follow visitors onto other people's sites).</p>${shareTable(r.exits, "Destination", "No visitors have left for another site yet.")}</div>

    <details class="card"><summary><b>Following visitors through your whole funnel</b></summary>
      <ol class="small" style="line-height:1.7">
        <li><b>Your other domains</b> (e.g. a separate quote or checkout site): install the same snippet there and add the domain under <a href="#/sites/${site.id}/settings">Site settings → Funnel domains</a>. Links and forms between your domains then carry the visitor and their variation along.</li>
        <li><b>Your CRM or sales team</b>: add <code>&lt;input type="hidden" name="liftlab_vid"&gt;</code> to lead forms. The snippet fills in the visitor's ID so it's stored with the lead.</li>
        <li><b>Later stages</b> (qualified lead, deal won, contract signed): send them from your CRM or server with an API key (Admin → API keys). Use the event name as a funnel step, or as a custom/revenue goal to measure it as a conversion:
<pre>curl -X POST ${esc(location.origin)}/api/sites/${site.id}/events \
  -H "Authorization: Bearer ll_…" -H "Content-Type: application/json" \
  -d '{"visitor_id": "&lt;liftlab_vid from the lead&gt;", "name": "deal_won", "value": 12000}'</pre></li>
        <li><b>Other people's sites</b>: only the click that left your site is recorded (the destination's domain and path).</li>
      </ol>
      <p class="small">Raw data: <a href="/api/experiments/${exp.id}/export/journeys?format=csv">journeys CSV</a> · <a href="/api/experiments/${exp.id}/export/journeys?format=ndjson">NDJSON</a> (every step after each visitor qualified).</p>
    </details>`;

  const lv = $("#liftviz");
  if (lv) {
    const help = { cum: "Share of all qualified visitors who reached each step, compared with control. Shows where a variant's advantage builds up or fades through the journey.",
      step: "Of the visitors who reached the previous step, how many reached this one, compared with control. Shows which step a variant actually improves." };
    const setMode = (mode) => {
      $$("[data-liftmode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.liftmode === mode)));
      $("#liftmode-help").textContent = help[mode];
      renderLiftViz(lv, r, exp, mode);
      try { sessionStorage.setItem("liftmode", mode); } catch { /* storage blocked */ }
    };
    $$("[data-liftmode]").forEach((b) => (b.onclick = () => setMode(b.dataset.liftmode)));
    let saved = "cum";
    try { saved = sessionStorage.getItem("liftmode") || "cum"; } catch { /* storage blocked */ }
    setMode(saved === "step" ? "step" : "cum");
  }
  const box = $("#funnel-steps");
  const bindRows = () => {
    $$("[data-rm]", box).forEach((b) => (b.onclick = () => { b.closest(".funnel-step").remove(); if (!box.children.length) box.insertAdjacentHTML("beforeend", stepRow()); bindRows(); }));
    $$('select[data-k="type"]', box).forEach((s) => (s.onchange = () => {
      const row = s.closest(".funnel-step");
      const cur = { name: $('[data-k="name"]', row).value, type: s.value, value: s.value === "goal" ? (exp.goals[0] || {}).id || "" : "" };
      row.outerHTML = stepRow(cur); bindRows();
    }));
  };
  bindRows();
  $("#add-step").onclick = () => { box.insertAdjacentHTML("beforeend", stepRow()); bindRows(); };
  $("#funnel-form").onsubmit = (e) => {
    e.preventDefault();
    const steps = $$(".funnel-step", box).map((row) => ({ name: $('[data-k="name"]', row).value, type: $('[data-k="type"]', row).value, value: $('[data-k="value"]', row).value }))
      .filter((s) => String(s.value).trim());
    guarded(e.submitter, async () => {
      await PATCH(`/api/experiments/${exp.id}`, { settings: { funnel: steps, journey_window_days: Number($("#jw").value) || 7 } });
      toast("Funnel saved");
      route();
    });
  };
}

// ------------------------------------------------------------- case study --
async function expCaseStudy(exp, el) {
  const list = await GET(`/api/experiments/${exp.id}/case-studies`);
  const cur = list[0];
  el.innerHTML = `
    <div class="row no-print" style="margin-bottom:14px">
      <button class="btn primary" id="gen">✨ ${cur ? "Regenerate" : "Generate"} case study with Claude</button>
      ${cur ? `<button class="btn" id="cpy">Copy Markdown</button><button class="btn" id="dl">Download .md</button><button class="btn" id="pr">Print / PDF</button>` : ""}
      <span class="small muted">${exp.status !== "completed" ? "Tip: generate after stopping the test and picking a winner." : ""}</span>
    </div>
    ${cur ? `<div class="card markdown" id="md"></div><p class="small muted no-print">Generated ${fmtDate(cur.created_at)} · ${esc(cur.model)} · ${list.length} version(s). Always check numbers against the Results tab before sending to a client.</p>`
      : `<div class="card empty"><div class="big">📄</div><p>Claude turns the results, hypothesis, variations and click data into a client-ready case study.</p></div>`}`;
  if (cur) {
    $("#md").innerHTML = window.DOMPurify && window.marked ? DOMPurify.sanitize(marked.parse(cur.markdown)) : `<pre>${esc(cur.markdown)}</pre>`;
    $("#cpy").onclick = () => copyText(cur.markdown);
    $("#dl").onclick = () => download(`case-study-${exp.id}.md`, cur.markdown, "text/markdown");
    $("#pr").onclick = () => window.print();
  }
  $("#gen").onclick = (e) => guarded(e.target, async () => {
    toast("Writing case study — this can take a minute…");
    await POST(`/api/experiments/${exp.id}/case-study`);
    expCaseStudy(exp, el);
  });
}

// ---------------------------------------------------------------- export --
async function expExport(exp, el) {
  const link = (kind, fmt) => `<a class="btn sm" href="/api/experiments/${exp.id}/export/${kind}?format=${fmt}">${fmt.toUpperCase()}</a>`;
  el.innerHTML = `<div class="card"><h2>Export data</h2>
    <table><tbody>
      <tr><td><b>Results summary</b><div class="small muted">Per goal × variation: rates, lifts, intervals, p-values, Bayesian probabilities.</div></td><td class="row">${link("summary", "csv")}${link("summary", "json")}</td></tr>
      <tr><td><b>Assignments</b><div class="small muted">One row per visitor: variation, first seen, device, browser, country, source.</div></td><td class="row">${link("assignments", "csv")}${link("assignments", "ndjson")}</td></tr>
      <tr><td><b>Conversions</b><div class="small muted">Unique conversions per visitor per goal, with counts and revenue.</div></td><td class="row">${link("conversions", "csv")}${link("conversions", "ndjson")}</td></tr>
      <tr><td><b>Raw events</b><div class="small muted">Every exposure and goal event for this experiment.</div></td><td class="row">${link("events", "csv")}${link("events", "ndjson")}</td></tr>
    </tbody></table>
    <p class="small muted">Programmatic access: create an API key under Admin, then <code>curl -H "Authorization: Bearer ll_…" ${location.origin}/api/experiments/${exp.id}/export/assignments?format=ndjson</code>. Full API reference at <a href="/api/docs" target="_blank">/api/docs</a>.</p>
    ${state.user.role === "admin" ? `<hr style="border:0;border-top:1px solid var(--border);margin:16px 0"><button class="btn danger" id="reset">Reset collected data…</button> <span class="small muted">Use after QA traffic polluted results. Irreversible.</span>` : ""}</div>`;
  const r = $("#reset");
  if (r) r.onclick = () => guarded(r, async () => {
    if (prompt(`Type the experiment name to delete all its data:\n${exp.name}`) !== exp.name) return toast("Cancelled");
    await DEL(`/api/experiments/${exp.id}/data`); toast("Data reset");
  });
}

// ================================================================== TOOLS ==
async function viewTools() {
  main.innerHTML = `
    <div class="page-head"><div class="grow"><h1>Calculators</h1><div class="sub">Plan tests before launch and sanity-check numbers from any source.</div></div></div>
    <div class="grid cols-2">
      <div class="card"><h2>Sample size & duration</h2>
        <form id="ss" class="grid cols-2">
          <label class="field"><span>Baseline conversion rate (%)</span><input type="number" name="b" value="3" step="0.01"></label>
          <label class="field"><span>Min. detectable effect (relative %)</span><input type="number" name="m" value="10" step="0.5"></label>
          <label class="field"><span>Daily visitors</span><input type="number" name="d" value="2000"></label>
          <label class="field"><span>Variations (incl. control)</span><input type="number" name="v" value="2" min="2"></label>
          <label class="field"><span>Confidence</span><select name="c"><option>0.9</option><option selected>0.95</option><option>0.99</option></select></label>
          <label class="field"><span>Power</span><select name="p"><option selected>0.8</option><option>0.85</option><option>0.9</option></select></label>
        </form><div id="ssout"></div></div>
      <div class="card"><h2>Significance & lift</h2>
        <form id="sg" class="grid cols-2">
          <label class="field"><span>Control visitors</span><input type="number" name="cv" value="10000"></label>
          <label class="field"><span>Control conversions</span><input type="number" name="cc" value="300"></label>
          <label class="field"><span>Variant visitors</span><input type="number" name="vv" value="10000"></label>
          <label class="field"><span>Variant conversions</span><input type="number" name="vc" value="345"></label>
        </form><div id="sgout"></div></div>
    </div>`;
  const ss = async () => {
    const d = formData($("#ss"));
    try {
      const p = await POST("/api/tools/sample-size", { baseline_rate: d.b / 100, mde: d.m / 100, daily_visitors: d.d, variations: d.v, confidence: +d.c, power: +d.p });
      $("#ssout").innerHTML = p.per_variant ? `<div class="grid cols-3">
        <div class="kpi"><div class="label">Per variation</div><div class="value">${num(p.per_variant)}</div></div>
        <div class="kpi"><div class="label">Total</div><div class="value">${num(p.total)}</div></div>
        <div class="kpi"><div class="label">Duration</div><div class="value">${p.days}d</div><div class="hint">run ${p.recommended_days}d (full weeks)</div></div></div>
        <p class="small muted">Bonferroni-adjusted for ${p.comparisons} comparison(s). Detectable lift with this traffic: ${p.mde_by_duration.map((m) => `${m.weeks}w → ${m.mde ? pct(m.mde, 1) : "—"}`).join(" · ")}</p>` : "<p class='muted'>Not computable.</p>";
    } catch (e) { $("#ssout").textContent = e.message; }
  };
  const sg = async () => {
    const d = formData($("#sg"));
    try {
      const r = await POST("/api/tools/significance", { control_visitors: d.cv, control_conversions: d.cc, variant_visitors: d.vv, variant_conversions: d.vc });
      $("#sgout").innerHTML = `<div class="banner ${r.significant ? (r.lift > 0 ? "good" : "bad") : "info"}"><span class="ico">${r.significant ? "✓" : "≈"}</span><div>
        <strong>${r.significant ? "Statistically significant at 95%" : "Not significant at 95%"}</strong>
        Lift ${signedPct(r.lift)} (95% CI ${signedPct(r.lift_ci[0])} … ${signedPct(r.lift_ci[1])}) · p = ${r.p_value.toPrecision(3)} ·
        P(variant beats control) = ${pct(r.prob_beat_control, 1)} · observed power ${r.power != null ? pct(r.power, 0) : "—"}
        ${r.srm.mismatch ? "<br><b>⚠ Sample ratio mismatch</b> — visitor counts are suspiciously unequal for a 50/50 split." : ""}</div></div>`;
    } catch (e) { $("#sgout").textContent = e.message; }
  };
  $("#ss").oninput = ss; $("#sg").oninput = sg; ss(); sg();
}

// ================================================================== ADMIN ==
async function viewAdmin() {
  const isAdmin = state.user.role === "admin";
  const [keys, users, audit] = await Promise.all([GET("/api/keys"), isAdmin ? GET("/api/users") : [], isAdmin ? GET("/api/audit?limit=100") : []]);
  main.innerHTML = `
    <div class="page-head"><div class="grow"><h1>Admin</h1></div></div>
    <div class="grid cols-2">
      <div class="card"><h2>API keys</h2>
        <p class="small muted">For pulling raw data into a warehouse/BI tool, or automating experiments via the <a href="/api/docs" target="_blank">REST API</a>.</p>
        <table><tbody>${keys.map((k) => `<tr><td><b>${esc(k.name)}</b><div class="small muted"><code>${esc(k.prefix)}…</code> · last used ${fmtDate(k.last_used_at)}</div></td>
          <td class="num"><button class="btn sm danger" data-delkey="${k.id}">Revoke</button></td></tr>`).join("") || "<tr><td class='muted'>No keys</td></tr>"}</tbody></table>
        <form id="kf" class="row" style="margin-top:10px"><input type="text" name="name" placeholder="Key name (e.g. BigQuery sync)" required style="flex:1"><button class="btn primary">Create key</button></form>
        <div id="newkey"></div></div>
      <div class="card"><h2>Account</h2>
        <form id="pf"><label class="field"><span>Current password</span><input type="password" name="current_password" required></label>
          <label class="field"><span>New password</span><input type="password" name="new_password" minlength="10" required></label>
          <button class="btn">Change password</button></form></div>
      ${isAdmin ? `<div class="card"><h2>Team</h2>
        <table><tbody>${users.map((u) => `<tr><td><b>${esc(u.email)}</b><div class="small muted">${esc(u.name)}</div></td><td>${esc(u.role)}</td>
          <td class="num">${u.id !== state.user.id ? `<button class="btn sm danger" data-deluser="${u.id}">Remove</button>` : ""}</td></tr>`).join("")}</tbody></table>
        <form id="uf" class="grid cols-2" style="margin-top:12px">
          <input type="email" name="email" placeholder="email" required><input type="text" name="name" placeholder="name">
          <input type="password" name="password" placeholder="initial password (10+ chars)" minlength="10" required>
          <select name="role"><option value="editor">Editor — build & launch</option><option value="viewer">Viewer — results only</option><option value="admin">Admin</option></select>
          <button class="btn primary">Add user</button></form></div>
      <div class="card"><h2>Audit log</h2><div class="table-wrap" style="max-height:420px;overflow:auto"><table><tbody>
        ${audit.map((a) => `<tr><td class="small">${fmtDate(a.ts)}</td><td class="small">${esc(a.user)}</td><td class="small"><code>${esc(a.action)}</code> ${esc(a.entity)} #${a.entity_id ?? ""}</td></tr>`).join("")}
      </tbody></table></div></div>` : ""}
    </div>`;
  $("#kf").onsubmit = async (e) => {
    e.preventDefault();
    await guarded(e.submitter, async () => {
      const k = await POST("/api/keys", formData(e.target));
      $("#newkey").innerHTML = `<div class="banner warn" style="margin-top:10px"><span class="ico">🔑</span><div><strong>Copy this key now — it won't be shown again.</strong><code>${esc(k.key)}</code></div></div>`;
    });
  };
  $$("[data-delkey]").forEach((b) => (b.onclick = () => guarded(b, async () => { if (confirm("Revoke key?")) { await DEL(`/api/keys/${b.dataset.delkey}`); route(); } })));
  $("#pf").onsubmit = async (e) => { e.preventDefault(); await guarded(e.submitter, async () => { await POST("/api/auth/password", formData(e.target)); e.target.reset(); toast("Password changed"); }); };
  if (isAdmin) {
    $("#uf").onsubmit = async (e) => { e.preventDefault(); await guarded(e.submitter, async () => { await POST("/api/users", formData(e.target)); route(); }); };
    $$("[data-deluser]").forEach((b) => (b.onclick = () => guarded(b, async () => { if (confirm("Remove user?")) { await DEL(`/api/users/${b.dataset.deluser}`); route(); } })));
  }
}

route();
