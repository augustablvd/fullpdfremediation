/*! LiftLab experimentation snippet. Install synchronously in <head> to avoid flicker. */
(function (window, document) {
  "use strict";
  var CFG = /*__LIFTLAB_CONFIG__*/ null;
  if (!CFG || window.__liftlabLoaded) return;

  // QA preview links (?ll_preview=TOKEN) load a preview config that includes
  // draft experiments, forced to one variation. Nothing is recorded in results.
  var pv = (window.location.search.match(/[?&]ll_preview=([\w.-]+)/) || [])[1];
  try { if (pv) sessionStorage.setItem("_ll_preview", pv); else pv = sessionStorage.getItem("_ll_preview"); } catch (e) {}
  if (window.location.search.indexOf("ll_preview=0") !== -1) { try { sessionStorage.removeItem("_ll_preview"); } catch (e) {} pv = null; }
  if (pv && pv !== "0" && !CFG.preview) {
    var ps = document.createElement("script");
    ps.src = CFG.endpoint + "/s/" + CFG.siteKey + ".js?preview=" + encodeURIComponent(pv);
    (document.head || document.documentElement).appendChild(ps);
    return;
  }
  window.__liftlabLoaded = true;

  var S = CFG.settings || {};
  var ENDPOINT = CFG.endpoint;
  var loc = window.location;
  var params = parseQuery(loc.search);
  var DEBUG = params.ll_debug === "1" || readCookie("_ll_debug") === "1";
  // Forced/preview page views are QA traffic: shown to the tester, never counted in results.
  var QA = !!CFG.preview || !!params.ll_force;
  var queue = [];
  var flushTimer = null;
  var activeExps = {};        // expId -> {exp, variation}
  var assignments = readAssignments(); // expId -> varId (sticky)
  var firedGoals = {};        // goalId -> true for this page
  var manualPending = {};     // experiment key -> experiment (activation=manual)
  var api = window.liftlab;   // pre-existing command queue (array) if any

  function log() {
    if (DEBUG && window.console) {
      var a = ["%c[LiftLab]", "color:#6d28d9;font-weight:bold"].concat([].slice.call(arguments));
      console.log.apply(console, a);
    }
  }

  // ------------------------------------------------------------------ utils --
  function parseQuery(q) {
    var out = {};
    (q || "").replace(/^\?/, "").split("&").forEach(function (p) {
      if (!p) return;
      var i = p.indexOf("=");
      var k = decodeURIComponent((i < 0 ? p : p.slice(0, i)).replace(/\+/g, " "));
      out[k] = i < 0 ? "" : decodeURIComponent(p.slice(i + 1).replace(/\+/g, " "));
    });
    return out;
  }
  function readCookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.$?*|{}()[\]\\/+^]/g, "\\$&") + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function writeCookie(name, value, days) {
    if (!storageAllowed()) return;
    var c = name + "=" + encodeURIComponent(value) + "; path=/; SameSite=Lax";
    if (days) c += "; max-age=" + Math.round(days * 86400);
    if (S.cookieDomain) c += "; domain=" + S.cookieDomain;
    if (loc.protocol === "https:") c += "; Secure";
    document.cookie = c;
  }
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { if (!storageAllowed()) return; try { window.localStorage.setItem(k, v); } catch (e) {} }
  function uuid() {
    if (window.crypto && crypto.getRandomValues) {
      var b = new Uint8Array(16); crypto.getRandomValues(b);
      return [].map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    }
    return (Date.now().toString(16) + Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2)).slice(0, 32);
  }
  function onReady(fn) {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  }
  function closest(el, sel) {
    while (el && el.nodeType === 1) {
      try { if ((el.matches || el.msMatchesSelector || el.webkitMatchesSelector).call(el, sel)) return el; }
      catch (e) { return null; }
      el = el.parentElement;
    }
    return null;
  }

  // MurmurHash3 x86 32-bit over UTF-8 — must match liftlab/bucketing.py exactly.
  function murmur(key, seed) {
    var bytes = unescape(encodeURIComponent(key));
    var len = bytes.length, h = seed >>> 0, rounded = len & ~3, i, k;
    var c1 = 0xcc9e2d51, c2 = 0x1b873593;
    for (i = 0; i < rounded; i += 4) {
      k = (bytes.charCodeAt(i) & 0xff) | ((bytes.charCodeAt(i + 1) & 0xff) << 8) |
          ((bytes.charCodeAt(i + 2) & 0xff) << 16) | ((bytes.charCodeAt(i + 3) & 0xff) << 24);
      k = Math.imul(k, c1); k = (k << 15) | (k >>> 17); k = Math.imul(k, c2);
      h ^= k; h = (h << 13) | (h >>> 19); h = (Math.imul(h, 5) + 0xe6546b64) | 0;
    }
    k = 0;
    switch (len & 3) {
      case 3: k ^= (bytes.charCodeAt(rounded + 2) & 0xff) << 16; /* falls through */
      case 2: k ^= (bytes.charCodeAt(rounded + 1) & 0xff) << 8; /* falls through */
      case 1: k ^= bytes.charCodeAt(rounded) & 0xff;
        k = Math.imul(k, c1); k = (k << 15) | (k >>> 17); k = Math.imul(k, c2); h ^= k;
    }
    h ^= len; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return h >>> 0;
  }
  function bucket(vid, salt) { return murmur(vid + ":" + salt, 0) % 10000; }

  // ---------------------------------------------------- consent / opt-outs --
  if (params.ll_optout === "1") writeCookieRaw("_ll_optout", "1", 3650);
  if (params.ll_debug === "1") writeCookieRaw("_ll_debug", "1", 1);
  if (params.ll_debug === "0") writeCookieRaw("_ll_debug", "", -1);
  function writeCookieRaw(n, v, d) { document.cookie = n + "=" + v + "; path=/; max-age=" + Math.round(d * 86400) + "; SameSite=Lax"; }

  var consent = !S.requireConsent || readCookie("_ll_consent") === "1";
  function storageAllowed() { return consent; }

  var BOT_RE = /bot|crawl|spider|slurp|bingpreview|headless|lighthouse|pingdom|gtmetrix|phantom|selenium|puppeteer|playwright|facebookexternalhit|embedly|quora link|whatsapp|preview/i;
  var isBot = BOT_RE.test(navigator.userAgent || "") || navigator.webdriver === true;
  var dnt = S.respectDnt && (navigator.doNotTrack === "1" || window.doNotTrack === "1" || navigator.globalPrivacyControl === true);
  var optedOut = readCookie("_ll_optout") === "1";
  var domainOk = !CFG.domains || !CFG.domains.length || CFG.domains.concat(S.linkedDomains || []).some(function (d) {
    var h = loc.hostname; return h === d || h.slice(-(d.length + 1)) === "." + d;
  });

  // --------------------------------------------------------- visitor & session --
  var vid = readCookie("_ll_vid") || lsGet("_ll_vid");
  var isNew = !vid;
  if (!vid) vid = uuid();
  var sid = readCookie("_ll_sid") || uuid();

  // ------------------------------------------------- cross-domain hand-off --
  // Links between the site's own domains (e.g. www.acme.com -> quote.acme-insurance.com)
  // carry ?_llx=vid~sid~time~assignments so the visitor, their variations and their
  // journey continue on the other domain. Only fresh hand-offs are accepted.
  var HANDOFF_PARAM = "_llx";
  (function adoptHandoff() {
    var raw = params[HANDOFF_PARAM];
    if (!raw) return;
    var parts = String(raw).split("~");
    var age = Date.now() - (+parts[2] || 0);
    if (/^[\w-]{8,64}$/.test(parts[0] || "") && age < 600000 && age > -120000) {
      vid = parts[0];
      isNew = false;
      if (/^[\w-]{8,64}$/.test(parts[1] || "")) sid = parts[1];
      (parts[3] || "").split("|").forEach(function (p) {
        var kv = p.split(".");
        if (kv.length === 2 && /^\d+$/.test(kv[0]) && /^\d+$/.test(kv[1])) assignments[kv[0]] = +kv[1];
      });
      log("visitor handed off from another domain");
    }
    // Keep the ID out of the address bar, bookmarks and shared links.
    try {
      var u = new URL(loc.href);
      u.searchParams["delete"](HANDOFF_PARAM);
      history.replaceState(history.state, "", u.toString());
      delete params[HANDOFF_PARAM];
    } catch (e) { /* old browser: harmless */ }
  })();
  function hostMatches(host, d) { d = String(d || "").toLowerCase().replace(/^\./, ""); return !!d && (host === d || host.slice(-(d.length + 1)) === "." + d); }
  function linkedHost(host) {
    host = String(host || "").toLowerCase();
    if (!host || host === loc.hostname.toLowerCase()) return false;
    return (CFG.domains || []).concat(S.linkedDomains || []).some(function (d) { return hostMatches(host, d); });
  }
  function handoffValue() {
    var a = Object.keys(assignments).map(function (k) { return k + "." + assignments[k]; }).join("|");
    return [vid, sid, Date.now(), a].join("~");
  }
  function decorate(url) {
    try {
      var u = new URL(url, loc.href);
      if (!/^https?:$/.test(u.protocol) || !linkedHost(u.hostname) || !consent) return url;
      u.searchParams.set(HANDOFF_PARAM, handoffValue());
      return u.toString();
    } catch (e) { return url; }
  }
  function persistIds() {
    writeCookie("_ll_vid", vid, 395); lsSet("_ll_vid", vid);
    writeCookie("_ll_sid", sid, 1 / 48); // 30-minute rolling session
  }

  function readAssignments() {
    var raw = readCookie("_ll_a") || lsGet("_ll_a") || "";
    var out = {};
    raw.split("|").forEach(function (p) { var kv = p.split("."); if (kv.length === 2) out[kv[0]] = +kv[1]; });
    return out;
  }
  function saveAssignments() {
    var s = Object.keys(assignments).map(function (k) { return k + "." + assignments[k]; }).join("|");
    writeCookie("_ll_a", s, 395); lsSet("_ll_a", s);
  }

  // ------------------------------------------------------------ environment --
  var ua = navigator.userAgent || "";
  var device = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua) ? "tablet"
    : /Mobi|iPhone|iPod|Android|BlackBerry|IEMobile|Opera Mini/i.test(ua) ? "mobile" : "desktop";
  var browser = /Edg\//.test(ua) ? "edge" : /OPR\/|Opera/.test(ua) ? "opera" : /Firefox\//.test(ua) ? "firefox"
    : /Chrome\/|CriOS/.test(ua) ? "chrome" : /Safari\//.test(ua) ? "safari" : "other";

  function normalizeUrl(u) {
    return String(u).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "")
      .replace(/[?#].*$/, "").replace(/\/+$/, "");
  }
  function ruleMatches(rule, url) {
    var v = rule.value || "";
    switch (rule.type) {
      case "all": return true;
      case "exact": return url === v;
      case "contains": return url.indexOf(v) !== -1;
      case "starts_with": return url.indexOf(v) === 0;
      case "regex": try { return new RegExp(v, "i").test(url); } catch (e) { return false; }
      case "simple": default: return normalizeUrl(url) === normalizeUrl(v);
    }
  }
  function urlMatches(rules, url) {
    url = url || loc.href;
    if (!rules || !rules.length) return true;
    var inc = rules.filter(function (r) { return r.include !== false; });
    var exc = rules.filter(function (r) { return r.include === false; });
    var ok = !inc.length || inc.some(function (r) { return ruleMatches(r, url); });
    return ok && !exc.some(function (r) { return ruleMatches(r, url); });
  }
  function audienceMatches(a) {
    if (!a) return true;
    if (a.devices && a.devices.length && a.devices.indexOf(device) === -1) return false;
    if (a.browsers && a.browsers.length && a.browsers.indexOf(browser) === -1) return false;
    if (a.visitor === "new" && !isNew) return false;
    if (a.visitor === "returning" && isNew) return false;
    if (a.countries && a.countries.length && a.countries.indexOf(CFG.country || "") === -1) return false;
    if (a.languages && a.languages.length) {
      var lang = (navigator.language || "").slice(0, 2).toLowerCase();
      if (a.languages.indexOf(lang) === -1) return false;
    }
    if (a.minWidth && window.innerWidth < a.minWidth) return false;
    if (a.maxWidth && window.innerWidth > a.maxWidth) return false;
    if (a.referrerContains && (document.referrer || "").indexOf(a.referrerContains) === -1) return false;
    var i;
    for (i = 0; a.query && i < a.query.length; i++) {
      var q = a.query[i];
      if (!(q.key in params) || (q.value && params[q.key] !== q.value)) return false;
    }
    for (i = 0; a.cookies && i < a.cookies.length; i++) {
      var c = a.cookies[i], cv = readCookie(c.name);
      if (cv === null || (c.value && cv !== c.value)) return false;
    }
    if (a.customJs) {
      try { if (!(new Function("return (" + a.customJs + ");"))()) return false; }
      catch (e) { log("audience customJs error", e); return false; }
    }
    return true;
  }

  // -------------------------------------------------------------- transport --
  function send(evt) {
    if (isBot || !consent) return;
    evt.ts = Date.now();
    evt.url = evt.url || loc.href;
    queue.push(evt);
    // Send on the next tick: events fired together (e.g. all exposures at page load)
    // share one request, and nothing waits around to be lost if the visitor
    // navigates away a moment later (pagehide beacons are not reliable everywhere).
    if (queue.length >= 20) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 0);
  }
  function flush(useBeacon) {
    clearTimeout(flushTimer); flushTimer = null;
    if (!queue.length) return;
    var body = JSON.stringify({
      vid: vid, sid: sid, isNew: isNew, device: device, browser: browser,
      ref: document.referrer || "", qa: QA, events: queue.splice(0, 50)
    });
    var url = ENDPOINT + "/t/" + CFG.siteKey;
    // text/plain avoids a CORS preflight; sendBeacon survives page unloads.
    if (useBeacon && navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }))) return;
    try {
      fetch(url, { method: "POST", body: body, keepalive: true, mode: "cors", credentials: "omit",
        headers: { "Content-Type": "text/plain" } })["catch"](function () {});
    } catch (e) {
      var x = new XMLHttpRequest(); x.open("POST", url, true); x.setRequestHeader("Content-Type", "text/plain"); x.send(body);
    }
    if (queue.length) flush(useBeacon);
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(true); });
  window.addEventListener("pagehide", function () { flush(true); });
  window.addEventListener("beforeunload", function () { flush(true); });

  // ------------------------------------------------- 3rd-party analytics hooks --
  // Exposure is mirrored into the client's own analytics so results can be
  // cross-checked (their analytics stays the source of truth / control).
  function notifyAnalytics(exp, v) {
    var a = S.analytics || {};
    var payload = {
      event: a.eventName || "liftlab_exposure",
      liftlab_experiment_id: exp.id, liftlab_experiment_name: exp.name,
      liftlab_variation_id: v.id, liftlab_variation_name: v.name,
      liftlab_variant_string: "LL-" + exp.id + "-" + v.id
    };
    try {
      if (a.dataLayer !== false) { window.dataLayer = window.dataLayer || []; window.dataLayer.push(payload); }
      if (a.ga4 !== false && typeof window.gtag === "function") {
        window.gtag("event", "experience_impression", { exp_variant_string: payload.liftlab_variant_string,
          experiment_name: exp.name, variation_name: v.name });
      }
      if (a.segment !== false && window.analytics && typeof window.analytics.track === "function") {
        window.analytics.track("Experiment Viewed", { experiment_id: exp.id, experiment_name: exp.name,
          variation_id: v.id, variation_name: v.name });
      }
      if (a.mixpanel !== false && window.mixpanel && typeof window.mixpanel.track === "function") {
        window.mixpanel.track("$experiment_started", { "Experiment name": exp.name, "Variant name": v.name });
      }
      if (a.heap !== false && window.heap && typeof window.heap.addUserProperties === "function") {
        var props = {}; props["LiftLab " + exp.name] = v.name; window.heap.addUserProperties(props);
      }
      if (a.clarity !== false && typeof window.clarity === "function") window.clarity("set", "liftlab_" + exp.id, v.name);
      if (a.hotjar !== false && typeof window.hj === "function") window.hj("event", "liftlab_" + exp.id + "_" + v.id);
      if (typeof window.liftlabOnExposure === "function") window.liftlabOnExposure(payload);
    } catch (e) { log("analytics hook error", e); }
  }

  // --------------------------------------------------------- anti-flicker --
  var hideStyle = null, hideTimer = null;
  function hidePage() {
    if (hideStyle || S.antiFlicker === false) return;
    hideStyle = document.createElement("style");
    hideStyle.id = "ll-anti-flicker";
    hideStyle.textContent = "html{opacity:0!important}";
    (document.head || document.documentElement).appendChild(hideStyle);
    hideTimer = setTimeout(revealPage, S.antiFlickerMs || 2000);
  }
  function revealPage() {
    clearTimeout(hideTimer);
    if (hideStyle && hideStyle.parentNode) hideStyle.parentNode.removeChild(hideStyle);
    hideStyle = null;
  }

  // ------------------------------------------------------------- applying --
  function waitFor(selector, cb, timeoutMs) {
    var done = false, found = [];
    function scan() {
      var els;
      try { els = document.querySelectorAll(selector); } catch (e) { return; }
      for (var i = 0; i < els.length; i++) {
        if (found.indexOf(els[i]) === -1) { found.push(els[i]); try { cb(els[i]); } catch (e2) { log("change error", e2); } }
      }
      if (els.length) done = true;
    }
    scan();
    if (window.MutationObserver) {
      var mo = new MutationObserver(scan);
      mo.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(function () { mo.disconnect(); if (!done) log("selector never appeared:", selector); }, timeoutMs || 10000);
    } else onReady(scan);
  }
  // ------------------------------------------------- section targeting --
  // A variation pinned to a section (e.g. [data-compid="…"]) has its CSS and change
  // selectors rewritten to live inside that section. ":scope" / "&" mean the section itself.
  function splitSelectors(sel) {
    var out = [], depth = 0, cur = "", quote = null;
    for (var i = 0; i < sel.length; i++) {
      var c = sel.charAt(i);
      if (quote) { if (c === quote && sel.charAt(i - 1) !== "\\") quote = null; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === "(" || c === "[") depth++;
      else if (c === ")" || c === "]") depth--;
      else if (c === "," && depth === 0) { out.push(cur); cur = ""; continue; }
      cur += c;
    }
    out.push(cur);
    return out;
  }
  function scopeSelector(sel, scope, css) {
    if (!scope || !sel) return sel;
    return splitSelectors(sel).map(function (part) {
      part = part.trim();
      if (!part) return part;
      if (/(^|[\s>+~(,])(:scope|&)(?![\w-])/.test(part)) return part.replace(/:scope(?![\w-])|&/g, scope);
      if (part.indexOf(scope) === 0) return part;
      // "body.dark h1" -> "body.dark <section> h1"; a bare "body"/"html" rule stays page-level.
      var root = /^((?:html|body|:root)(?![\w-])[^\s>+~]*)\s+([^>+~].*)$/i.exec(part);
      if (root) return root[1] + " " + scope + " " + root[2];
      if (/^(html|body|:root)(?![\w-])[^\s>+~]*$/i.test(part)) return part;
      // CSS only: ".hero h1" when the section itself is .hero matches inside it, and with the section as the first step.
      var head = firstCompound(part);
      if (css && head && !/^[>+~*]/.test(head) && !/::/.test(head)) return scope + " " + part + ", " + scope + ":is(" + head + ")" + part.slice(head.length);
      return scope + " " + part;
    }).join(", ");
  }
  function firstCompound(part) {
    var depth = 0, quote = null;
    for (var i = 0; i < part.length; i++) {
      var c = part.charAt(i);
      if (quote) { if (c === quote && part.charAt(i - 1) !== "\\") quote = null; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === "(" || c === "[") depth++;
      else if (c === ")" || c === "]") depth--;
      else if (depth === 0 && /[\s>+~]/.test(c)) return part.slice(0, i);
    }
    return part;
  }
  function scopeRules(rules, scope) {
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      try {
        if (r.selectorText != null && r.style) r.selectorText = scopeSelector(r.selectorText, scope, true);
        else if (r.cssRules && !/keyframes/i.test(r.constructor && r.constructor.name || "") && r.type !== 7) scopeRules(r.cssRules, scope);
      } catch (e) { log("could not scope CSS rule", e); }
    }
  }

  function matches(el, sel) {
    var fn = el.matches || el.msMatchesSelector || el.webkitMatchesSelector;
    try { return !!fn && fn.call(el, sel); } catch (e) { return false; }
  }
  function textOutside(parent, child) {
    for (var n = parent.firstChild; n; n = n.nextSibling) if (n !== child && n.nodeType === 3 && /\S/.test(n.nodeValue)) return true;
    return false;
  }
  var INSERTS = { html: 1, insert_before: 1, insert_after: 1, prepend: 1, append: 1 };
  function applyChange(ch, scope) {
    var sel = scopeSelector(ch.selector, scope);
    waitFor(sel, function (el) {
      if (el.__llApplied && el.__llApplied.indexOf(ch) !== -1) return;
      (el.__llApplied = el.__llApplied || []).push(ch);
      switch (ch.action) {
        case "text": el.textContent = ch.value; break;
        case "html": el.innerHTML = ch.value; break;
        case "attr": el.setAttribute(ch.name, ch.value); break;
        case "style": el.style.cssText += ";" + ch.value; break;
        case "hide": el.style.setProperty("display", "none", "important"); break;
        case "remove": el.parentNode && el.parentNode.removeChild(el); break;
        case "image": el.setAttribute("src", ch.value); el.removeAttribute("srcset"); break;
        case "link": el.setAttribute("href", ch.value); break;
        case "class_add": el.classList.add.apply(el.classList, String(ch.value).split(/\s+/)); break;
        case "class_remove": el.classList.remove.apply(el.classList, String(ch.value).split(/\s+/)); break;
        case "insert_before": el.insertAdjacentHTML("beforebegin", ch.value); break;
        case "insert_after": el.insertAdjacentHTML("afterend", ch.value); break;
        case "prepend": el.insertAdjacentHTML("afterbegin", ch.value); break;
        case "append": el.insertAdjacentHTML("beforeend", ch.value); break;
      }
      if (INSERTS[ch.action]) {
        // Markup we just inserted may match the selector too; don't apply the change to it again,
        // or it would keep inserting into its own output and freeze the page.
        var again = document.querySelectorAll(sel);
        for (var i = 0; i < again.length; i++) if (!again[i].__llApplied || again[i].__llApplied.indexOf(ch) === -1) (again[i].__llApplied = again[i].__llApplied || []).push(ch);
      }
    });
  }
  // Replace the contents of every element matching `scope` with v.html. While the page is
  // still parsing, the section is hidden and swapped at DOMContentLoaded: the parser would
  // otherwise keep appending the original children after our markup.
  function replaceSection(v, scope, after) {
    var hide = document.createElement("style"), started = false;
    hide.id = "ll-h-" + v.id;
    hide.textContent = scope + "{visibility:hidden!important}";
    (document.head || document.documentElement).appendChild(hide);
    function unhide() { if (hide.parentNode) hide.parentNode.removeChild(hide); }
    function swap(el) {
      if (el.__llHtml === v.id) return;
      el.__llHtml = v.id;
      try {
        el.innerHTML = v.html;
        // If the markup was the section itself (its wrapper tag pasted too), keep only its contents.
        var kids = el.children;
        if (kids.length === 1 && matches(kids[0], scope) && !textOutside(el, kids[0])) {
          var wrap = kids[0];
          for (var a = 0; a < wrap.attributes.length; a++) el.setAttribute(wrap.attributes[a].name, wrap.attributes[a].value);
          el.innerHTML = wrap.innerHTML;
        }
        // Never swap a section that came from our own markup: that would nest forever and freeze the page.
        var inner = el.querySelectorAll(scope);
        for (var i = 0; i < inner.length; i++) inner[i].__llHtml = v.id;
      } catch (e) { log("section HTML error", e); }
    }
    function start() {
      if (started) return;
      started = true;
      waitFor(scope, swap, 30000);  // existing sections now, and any rendered later (SPAs)
      unhide();
      after();
    }
    onReady(start);
    setTimeout(function () { unhide(); }, 30000);
  }
  function injectCss(id, css, scope) {
    if (!css || document.getElementById(id)) return;
    var st = document.createElement("style");
    st.id = id; st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
    if (scope && st.sheet) {
      try { scopeRules(st.sheet.cssRules, scope); } catch (e) { log("could not scope CSS", e); }
    }
  }
  function loadScript(src, cb) {
    var s = document.createElement("script");
    s.src = src; s.async = false;
    if (cb) { s.onload = cb; s.onerror = function () { log("could not load", src); cb(); }; }
    (document.head || document.documentElement).appendChild(s);
    return s;
  }
  function runJs(code, exp, v, scope) {
    if (!code) return;
    var helpers = {
      waitFor: waitFor, onReady: onReady, track: track, experiment: exp, variation: v,
      log: log, loadScript: loadScript, $: function (s) { return document.querySelector(s); },
      $$: function (s) { return [].slice.call(document.querySelectorAll(s)); }
    };
    function run() {
      try { if (typeof code === "function") code(helpers); else new Function("ll", code)(helpers); }
      catch (e) { log("variation JS error in", exp.name, v.name, e); }
    }
    if (!scope) return onReady(run);
    // Pinned to a section: run once it exists, with helpers that look inside it.
    var ran = false;
    waitFor(scope, function (el) {
      if (ran) return;
      ran = true;
      helpers.target = el;
      helpers.find = function (s) { return el.querySelector(s); };
      helpers.findAll = function (s) { return [].slice.call(el.querySelectorAll(s)); };
      helpers.within = function (s, fn) { waitFor(scopeSelector(s, scope), fn); };
      run();
    }, 30000);
  }
  // ---------------------------------------------------------- code block --
  // A variation's single code box (HTML + <style> + <script>), parsed by the browser itself
  // so comments, strings, SVG and templates are handled exactly as on a normal page.
  var JS_TYPES = /^(?:|text\/javascript|application\/javascript|module)$/i;
  function parseCode(code) {
    var t = document.createElement("template");
    t.innerHTML = code;
    var frag = t.content || t, css = [], scripts = [], n, next, i;
    for (n = frag.firstChild; n; n = next) {  // top-level <style> blocks are scoped to the section
      next = n.nextSibling;
      if (n.nodeType === 1 && n.tagName === "STYLE") {
        var media = n.getAttribute("media");
        css.push(media ? "@media " + media + "{" + n.textContent + "}" : n.textContent);
        frag.removeChild(n);
      }
    }
    var found = frag.querySelectorAll("script");  // scripts anywhere in the markup run after it is in place
    for (i = 0; i < found.length; i++) {
      var s = found[i];
      if (!JS_TYPES.test((s.getAttribute("type") || "").trim())) continue;  // JSON-LD, templates…
      scripts.push({ src: s.getAttribute("src") || "", code: s.textContent });
      s.parentNode.removeChild(s);
    }
    var holder = document.createElement("div");
    holder.appendChild(frag.cloneNode(true));
    var markup = /\S/.test(holder.textContent) || holder.querySelector("*") ? holder.innerHTML : "";
    return { css: css.join("\n"), scripts: scripts, markup: markup };
  }
  function applyCode(exp, v, scope) {
    var parts;
    try { parts = parseCode(v.code); } catch (e) { log("could not read variation code", e); return; }
    injectCss("ll-v-" + v.id, parts.css, scope);
    function runAll() {
      (v.changes || []).forEach(function (ch) { applyChange(ch, scope); });
      if (!parts.scripts.length) return;
      runJs(function (ll) {
        (function next(i) {
          if (i >= parts.scripts.length) return;
          var s = parts.scripts[i];
          if (s.src) return loadScript(s.src, function () { next(i + 1); });  // keep page order
          try { new Function("ll", s.code)(ll); } catch (e) { log("variation script error in", exp.name, v.name, e); }
          next(i + 1);
        })(0);
      }, exp, v, scope);
    }
    if (scope && parts.markup) replaceSection({ id: v.id, html: parts.markup }, scope, runAll);
    else runAll();
  }

  function mergeQuery(target) {
    try {
      var t = new URL(target, loc.href), cur = new URL(loc.href);
      cur.searchParams.forEach(function (val, key) { if (!t.searchParams.has(key)) t.searchParams.set(key, val); });
      if (!t.hash && cur.hash) t.hash = cur.hash;
      return t.toString();
    } catch (e) { return target; }
  }

  function pickVariation(exp, forcedKey) {
    var vs = exp.variations;
    if (forcedKey != null) {
      for (var i = 0; i < vs.length; i++) if (vs[i].key === forcedKey || String(vs[i].id) === String(forcedKey)) return vs[i];
    }
    var stored = assignments[exp.id];
    if (stored) for (var j = 0; j < vs.length; j++) if (vs[j].id === stored) return vs[j];
    if (bucket(vid, exp.id + ":traffic") >= exp.traffic * 100) return null;
    var total = 0, w;
    for (w = 0; w < vs.length; w++) total += Math.max(vs[w].weight, 0);
    if (total <= 0) return vs[0];
    var point = bucket(vid, String(exp.id)) / 10000 * total, acc = 0;
    for (w = 0; w < vs.length; w++) {
      if (vs[w].weight <= 0) continue;
      acc += vs[w].weight;
      if (point < acc) return vs[w];
    }
    return vs[vs.length - 1];
  }

  var forced = {};
  (params.ll_force || "").split(",").forEach(function (p) { var kv = p.split(":"); if (kv.length === 2) forced[kv[0]] = kv[1]; });
  if (CFG.preview) forced[CFG.preview.experimentId] = CFG.preview.variationKey;

  function excludedByGroup(exp) {
    if (!exp.group || forced[exp.id] != null || forced[exp.key] != null) return false;
    var members = (CFG.groups || {})[exp.group] || [];
    if (members.length < 2) return false;
    return members[murmur(vid + ":group:" + exp.group, 0) % members.length] !== exp.id;
  }

  function activate(exp, opts) {
    opts = opts || {};
    if (activeExps[exp.id]) return activeExps[exp.id].variation;
    var f = forced[exp.id] != null ? forced[exp.id] : forced[exp.key];
    if (f == null) {
      if (!urlMatches(exp.urlRules) || !audienceMatches(exp.audience) || excludedByGroup(exp)) return null;
    }
    var v = pickVariation(exp, f);
    if (!v) { log("not in traffic allocation:", exp.name); return null; }
    activeExps[exp.id] = { exp: exp, variation: v };
    if (f == null) { assignments[exp.id] = v.id; saveAssignments(); }
    log("experiment", exp.name, "→", v.name, f != null ? "(forced)" : "");

    if (exp.type === "split_url" && v.redirect && !params.ll_r) {
      var target = mergeQuery(v.redirect);
      if (normalizeUrl(target) !== normalizeUrl(loc.href)) {
        send({ type: "exposure", e: exp.id, v: v.id });
        flush(true);
        var sep = target.indexOf("?") === -1 ? "?" : "&";
        var hashAt = target.indexOf("#");
        target = hashAt === -1 ? target + sep + "ll_r=1" : target.slice(0, hashAt) + sep + "ll_r=1" + target.slice(hashAt);
        loc.replace(target);
        return v;
      }
    }
    var scope = v.target || "";
    injectCss("ll-g-" + exp.id, exp.globalCss);
    if (v.code) {
      applyCode(exp, v, scope);
    } else if (scope && v.html) {
      // Older variations with separate html/css/js. Swap in the section's new markup first; changes and JS then apply to it.
      injectCss("ll-v-" + v.id, v.css, scope);
      replaceSection(v, scope, function () { (v.changes || []).forEach(function (ch) { applyChange(ch, scope); }); runJs(v.js, exp, v, scope); });
    } else {
      injectCss("ll-v-" + v.id, v.css, scope);
      (v.changes || []).forEach(function (ch) { applyChange(ch, scope); });
      runJs(v.js, exp, v, scope);
    }
    runJs(exp.globalJs, exp, v);
    if (scope) {
      // Only count visitors who actually reach the section under test (all arms alike).
      var exposed = false;
      waitFor(scope, function () {
        if (exposed) return;
        exposed = true;
        log("section in view:", scope);
        send({ type: "exposure", e: exp.id, v: v.id });
        notifyAnalytics(exp, v);
      }, 30000);
    } else {
      send({ type: "exposure", e: exp.id, v: v.id });
      notifyAnalytics(exp, v);
    }
    if (!opts.silent) evaluatePageGoals();
    return v;
  }

  // ---------------------------------------------------------------- goals --
  function goalCandidates(filterFn) {
    var out = [];
    (CFG.experiments || []).forEach(function (exp) {
      if (!assignments[exp.id] && !activeExps[exp.id]) return; // only experiments the visitor is in
      (exp.goals || []).forEach(function (g) { if (filterFn(g)) out.push({ exp: exp, goal: g }); });
    });
    return out;
  }
  function fireGoal(exp, goal, extra) {
    var onceKey = goal.id;
    if (goal.type !== "revenue" && goal.type !== "custom" && goal.type !== "click" && firedGoals[onceKey]) return;
    firedGoals[onceKey] = true;
    var e = { type: "goal", e: exp.id, g: goal.id };
    if (extra) for (var k in extra) e[k] = extra[k];
    log("goal", goal.name || goal.id, "for", exp.name, extra || "");
    send(e);
  }
  function evaluatePageGoals() {
    goalCandidates(function (g) { return g.type === "pageview"; }).forEach(function (c) {
      if (urlMatches(c.goal.urlRules)) fireGoal(c.exp, c.goal);
    });
  }
  function track(eventName, props) {
    props = props || {};
    var revenue = props.revenue != null ? +props.revenue : null;
    goalCandidates(function (g) {
      return (g.type === "custom" && g.eventName === eventName) ||
             (g.type === "revenue" && (!g.eventName || g.eventName === eventName) && revenue != null);
    }).forEach(function (c) { fireGoal(c.exp, c.goal, revenue != null ? { value: revenue } : null); });
    send({ type: "custom", name: eventName, value: revenue, props: props, exps: currentExps() });
  }
  function currentExps() {
    var m = {}; for (var k in assignments) m[k] = assignments[k]; return m;
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id && !/\d{3,}|[:]/.test(el.id)) return "#" + el.id;
    var parts = [];
    while (el && el.nodeType === 1 && parts.length < 5) {
      var part = el.tagName.toLowerCase();
      if (el.id && !/\d{3,}|[:]/.test(el.id)) { parts.unshift("#" + el.id); break; }
      var cls = [].slice.call(el.classList || []).filter(function (c) { return !/\d{3,}|^(is-|has-|active|hover|focus)/.test(c); }).slice(0, 2);
      if (cls.length) part += "." + cls.join(".");
      var parent = el.parentElement;
      if (parent) {
        var same = [].filter.call(parent.children, function (s) { return s.tagName === el.tagName; });
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(el) + 1) + ")";
      }
      parts.unshift(part);
      el = parent;
    }
    return parts.join(" > ");
  }

  // Where visitors go next: links to the site's other domains carry the visitor along;
  // links to anyone else's site are recorded as exits (domain and path only).
  function exitTo(href, text) {
    try {
      var u = new URL(href, loc.href);
      if (!/^https?:$/.test(u.protocol) || u.hostname.toLowerCase() === loc.hostname.toLowerCase() || linkedHost(u.hostname)) return false;
      send({ type: "exit", dest: u.protocol + "//" + u.host + u.pathname, text: String(text || "").trim().slice(0, 80), exps: currentExps() });
      flush(true);
      return true;
    } catch (e) { return false; }
  }
  function followLink(a) {
    if (!a || !a.getAttribute) return;
    var href = a.getAttribute("href");
    if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) return;
    var dest = decorate(href);
    if (dest !== href) { a.setAttribute("href", dest); return; }
    exitTo(href, a.innerText || a.getAttribute("aria-label") || "");
  }
  // Forms that feed a CRM can carry the visitor ID: <input type="hidden" name="liftlab_vid">.
  function fillVisitorFields(root) {
    if (!consent || !root || !root.querySelectorAll) return;
    [].forEach.call(root.querySelectorAll('input[name="liftlab_vid"],input[data-liftlab-vid]'), function (i) { i.value = vid; });
  }

  function bindGoalListeners() {
    fillVisitorFields(document);
    document.addEventListener("click", function (ev) {
      var t = ev.target;
      goalCandidates(function (g) { return g.type === "click" || g.type === "engagement"; }).forEach(function (c) {
        if (c.goal.urlRules && c.goal.urlRules.length && !urlMatches(c.goal.urlRules)) return;
        if (c.goal.type === "engagement" || (c.goal.selector && closest(t, c.goal.selector))) {
          fireGoal(c.exp, c.goal, { sel: c.goal.selector });
        }
      });
      followLink(closest(t, "a[href]"));
      if (S.clickTracking) {
        var el = closest(t, "a,button,input,select,textarea,label,[role=button],[onclick],[data-ll-track]") || t;
        var docW = Math.max(document.documentElement.scrollWidth, 1);
        send({ type: "click", sel: cssPath(el), text: (el.innerText || el.value || el.alt || "").trim().slice(0, 80),
          x: ev.pageX / docW, y: ev.pageY, exps: currentExps() });
      }
    }, true);
    document.addEventListener("auxclick", function (ev) { followLink(closest(ev.target, "a[href]")); }, true);
    document.addEventListener("submit", function (ev) {
      var form = ev.target;
      fillVisitorFields(form);
      if (form && form.getAttribute) {
        var action = form.getAttribute("action");
        if (action) {
          var dest = decorate(action);
          if (dest !== action) form.setAttribute("action", dest);
          else exitTo(action, "form");
        }
      }
      goalCandidates(function (g) { return g.type === "form_submit"; }).forEach(function (c) {
        if (c.goal.urlRules && c.goal.urlRules.length && !urlMatches(c.goal.urlRules)) return;
        if (!c.goal.selector || closest(ev.target, c.goal.selector)) fireGoal(c.exp, c.goal);
      });
    }, true);
    var scrollGoals = goalCandidates(function (g) { return g.type === "scroll_depth"; });
    if (scrollGoals.length) {
      window.addEventListener("scroll", function () {
        var h = document.documentElement.scrollHeight - window.innerHeight;
        var pct = h > 0 ? (window.pageYOffset / h) * 100 : 100;
        scrollGoals.forEach(function (c) {
          if (pct >= (c.goal.threshold || 50) && urlMatches(c.goal.urlRules)) fireGoal(c.exp, c.goal);
        });
      }, { passive: true });
    }
    goalCandidates(function (g) { return g.type === "time_on_page"; }).forEach(function (c) {
      if (!urlMatches(c.goal.urlRules)) return;
      var needed = (c.goal.threshold || 30) * 1000, visible = 0, last = Date.now();
      var iv = setInterval(function () {
        var now = Date.now();
        if (document.visibilityState === "visible") visible += now - last;
        last = now;
        if (visible >= needed) { clearInterval(iv); fireGoal(c.exp, c.goal); }
      }, 1000);
    });
  }

  // -------------------------------------------------------------- debug UI --
  function debugBadge() {
    if (!DEBUG && !QA) return;
    onReady(function () {
      var d = document.createElement("div");
      d.style.cssText = "position:fixed;z-index:2147483647;bottom:12px;right:12px;background:#1e1b4b;color:#fff;" +
        "font:12px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:8px;max-width:320px;box-shadow:0 4px 20px rgba(0,0,0,.3)";
      var rows = Object.keys(activeExps).map(function (k) {
        var a = activeExps[k];
        return "<div><b>" + esc(a.exp.name) + "</b><br>→ " + esc(a.variation.name) + "</div>";
      });
      d.innerHTML = "<div style='font-weight:700;margin-bottom:4px'>LiftLab " + (QA ? "preview (no data recorded)" : "debug") +
        "</div>" + (rows.join("<hr style='border:0;border-top:1px solid #4338ca;margin:6px 0'>") || "No active experiments on this page") +
        "<div style='margin-top:6px;opacity:.7'>visitor " + vid.slice(0, 8) + "… · <a href='#' style='color:#c4b5fd'>close</a></div>";
      d.querySelector("a").onclick = function (e) { e.preventDefault(); d.remove(); };
      document.body.appendChild(d);
    });
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }

  // ------------------------------------------------------------ public API --
  function handle(cmd) {
    if (!cmd || !cmd.length) return;
    var name = cmd[0];
    if (name === "track") track(cmd[1], cmd[2]);
    else if (name === "revenue") track(cmd[2] || "purchase", { revenue: cmd[1] });
    else if (name === "activate") {
      var exp = manualPending[cmd[1]] || (CFG.experiments || []).filter(function (e) { return e.key === cmd[1] || e.id === cmd[1]; })[0];
      if (exp) activate(exp);
    } else if (name === "consent") {
      if (cmd[1] && !consent) { consent = true; writeCookie("_ll_consent", "1", 395); boot(); }
      else if (!cmd[1]) { writeCookieRaw("_ll_consent", "", -1); consent = false; }
    } else if (name === "optOut") writeCookieRaw("_ll_optout", "1", 3650);
  }
  var publicApi = {
    push: function () { for (var i = 0; i < arguments.length; i++) handle(arguments[i]); },
    track: track,
    revenue: function (amount, eventName) { track(eventName || "purchase", { revenue: amount }); },
    activate: function (key) { handle(["activate", key]); },
    consent: function (granted) { handle(["consent", granted !== false]); },
    getVariation: function (key) {
      for (var k in activeExps) if (activeExps[k].exp.key === key || +k === key) return activeExps[k].variation.key;
      return null;
    },
    visitorId: function () { return vid; },
    decorate: decorate,
    active: function () { return activeExps; },
    flush: flush,
    version: "1.0.0"
  };

  // ------------------------------------------------------------------ boot --
  var booted = false;
  function boot() {
    if (booted) return;
    if (!consent) { log("waiting for consent"); return; }
    booted = true;
    persistIds();
    var exps = CFG.experiments || [];
    // Pre-hide only if a visual experiment will run on this page.
    var willApply = exps.some(function (e) {
      return e.type !== "split_url" && e.activation !== "manual" && (forced[e.id] != null || forced[e.key] != null ||
        (urlMatches(e.urlRules) && audienceMatches(e.audience)));
    });
    if (willApply) hidePage();
    exps.forEach(function (e) {
      if (e.activation === "manual") { manualPending[e.key] = e; return; }
      activate(e, { silent: true });
    });
    onReady(function () { setTimeout(revealPage, 0); });
    evaluatePageGoals();
    onReady(bindGoalListeners);
    send({ type: "pageview", exps: currentExps(), title: document.title });
    debugBadge();
  }

  // Single-page apps: re-evaluate targeting on client-side navigation.
  function onUrlChange() {
    params = parseQuery(loc.search);
    for (var k in firedGoals) if (firedGoals.hasOwnProperty(k)) delete firedGoals[k];
    (CFG.experiments || []).forEach(function (e) {
      if (e.activation === "spa" && !activeExps[e.id]) activate(e, { silent: true });
    });
    evaluatePageGoals();
    send({ type: "pageview", exps: currentExps(), title: document.title });
  }
  ["pushState", "replaceState"].forEach(function (m) {
    var orig = history[m];
    if (!orig) return;
    history[m] = function () { var r = orig.apply(this, arguments); setTimeout(onUrlChange, 0); return r; };
  });
  window.addEventListener("popstate", onUrlChange);

  // Element picker mode (opened from the dashboard)
  var pick = (loc.hash.match(/ll_pick=([\w-]+)/) || [])[1];
  if (pick) {
    var s = document.createElement("script");
    s.src = ENDPOINT + "/s/picker.js?token=" + pick;
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
  }

  var pending = Array.isArray(api) ? api : [];
  window.liftlab = publicApi;
  if (pick || isBot || dnt || optedOut || !domainOk) {
    log("inactive:", { picker: !!pick, bot: isBot, dnt: dnt, optedOut: optedOut, domainOk: domainOk });
  } else {
    boot();
  }
  pending.forEach(handle);
})(window, document);
