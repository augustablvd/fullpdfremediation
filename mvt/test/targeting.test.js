import assert from "node:assert/strict";
import { test } from "node:test";
import { combineCode, extractSection, splitCode, targetSelector } from "../src/targeting.js";

test("targetSelector turns a section id into a selector", () => {
  assert.equal(targetSelector("", "data-compid"), "");
  assert.equal(targetSelector("  ", "data-compid"), "");
  assert.equal(targetSelector("AllstateSnippet-a39867e0", "data-compid"), '[data-compid="AllstateSnippet-a39867e0"]');
  assert.equal(targetSelector("hero-1", "data-section"), '[data-section="hero-1"]');
  assert.equal(targetSelector("data-id=promo", "data-compid"), '[data-id="promo"]');
  assert.equal(targetSelector("#hero", "data-compid"), "#hero");
  assert.equal(targetSelector(".hero-card", "data-compid"), ".hero-card");
  assert.equal(targetSelector('[data-compid="x"]', "data-compid"), '[data-compid="x"]');
  assert.equal(targetSelector("main > div", "data-compid"), "main > div");
  assert.equal(targetSelector('we"ird', "data-compid"), '[data-compid="we\\"ird"]');
});

test("extractSection returns just the targeted section", () => {
  const html = `<main id="maincontent"><div data-compid="nav"><div>menu</div></div>
    <div style="opacity:1" data-compid="hero-1"><div><h1>Hi</h1></div><div>more</div></div>
    <div data-compid="footer">f</div></main>`;
  const hero = extractSection(html, targetSelector("hero-1", "data-compid"));
  assert.ok(hero.startsWith('<div style="opacity:1" data-compid="hero-1">'));
  assert.ok(hero.endsWith("<div>more</div></div>"));
  assert.ok(!hero.includes("footer"));
  assert.ok(extractSection(html, "#maincontent").includes("footer"));
  assert.equal(extractSection(html, targetSelector("missing", "data-compid")), null);
  assert.equal(extractSection(html, "main > div"), null);
});

test("innerHtml drops the section's own tags", async () => {
  const { innerHtml } = await import("../src/targeting.js");
  assert.equal(innerHtml('<div data-compid="x" class="a"><h1>Hi</h1><p>x</p></div>'), "<h1>Hi</h1><p>x</p>");
  assert.equal(innerHtml("<section>\n  <h1>Hi</h1>\n</section>\n"), "\n  <h1>Hi</h1>\n");
});

test("email addresses in tracked URLs are redacted", async () => {
  const { redactUrl } = await import("../src/routes/public.js");
  assert.equal(redactUrl("https://a.test/q?email=jo%40example.com&zip=60601"), "https://a.test/q?email=[redacted]&zip=60601");
  assert.equal(redactUrl("https://a.test/q?e=jo.smith@mail.example.co.uk"), "https://a.test/q?e=[redacted]");
  assert.equal(redactUrl("https://a.test/pricing?plan=premium"), "https://a.test/pricing?plan=premium");
});

test("page snapshots refuse private addresses, including IP literals", async () => {
  const { fetchHtml, FetchError } = await import("../src/pageFetch.js");
  const { settings } = await import("../src/config.js");
  const prev = settings.allowPrivateFetch;
  settings.allowPrivateFetch = false;
  try {
    for (const u of ["http://127.0.0.1:1/", "http://[::1]:1/", "http://10.0.0.5/", "http://169.254.169.254/latest/meta-data/", "http://localhost:1/"]) {
      await assert.rejects(fetchHtml(u), (e) => e instanceof FetchError && /private|internal/i.test(e.message), u);
    }
  } finally {
    settings.allowPrivateFetch = prev;
  }
});

test("splitCode separates markup, styles and scripts", () => {
  const sel = targetSelector("hero-1");
  assert.deepEqual(splitCode("<h1>Hi</h1>", sel), { html: "<h1>Hi</h1>", css: "", js: "" });
  assert.deepEqual(splitCode('<div data-compid="hero-1"><h1>Hi</h1></div>', sel), { html: "<h1>Hi</h1>", css: "", js: "" });
  // Not the target section: left as-is.
  assert.equal(splitCode('<div data-compid="other"><h1>Hi</h1></div>', sel).html, '<div data-compid="other"><h1>Hi</h1></div>');
  const ld = '<script type="application/ld+json">{"a":1}</script>';
  assert.equal(splitCode(ld, sel).html, ld, "non-JS scripts stay in the markup");
  assert.equal(splitCode('<script type="module">x()</script>', sel).js, "x()");
  const parts = splitCode("<p>A</p>\n<style>\n  p { color: red }\n</style>\n<script>go()</script>", sel);
  assert.deepEqual(parts, { html: "<p>A</p>", css: "p { color: red }", js: "go()" });
  assert.deepEqual(splitCode(combineCode(parts), sel), parts, "round-trips");
});
