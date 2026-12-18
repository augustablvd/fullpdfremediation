# LiftLab: self-hosted A/B, split-URL and multivariate testing

LiftLab runs on **your** server. You add one snippet to a client's site, and a per-site **activation switch** turns testing on or off. While the switch is off, the client's site, funnel and analytics run exactly as normal, so they stay your baseline (control). When it's on, LiftLab buckets visitors, applies variations, tracks goals and clicks, and does the statistics. Claude writes variation code from design mockups and writes a case study when a test ends.

## Features

| Area | What's included |
|---|---|
| **Test types** | A/B/n, full-factorial **multivariate** (factors × levels, auto-generated combinations, main-effects analysis), **split URL** (redirects that keep query parameters), **multi-armed bandit** (Thompson sampling, re-weighted hourly) |
| **Activation** | Per-site master switch, an approval gate on every launch, pause/resume/stop, mutual-exclusion groups, traffic allocation %, weighted splits for cautious ramps |
| **Targeting** | URL rules (simple/exact/contains/starts-with/regex, include and exclude), device, browser, new/returning, country (CDN header), language, viewport, query parameters, cookies, referrer, custom JS condition, SPA route changes, manual activation |
| **Section targeting** | Pin each variation to one section of the page by its `data-compid` (or any attribute or CSS selector). Replace its HTML (loaded from the live page, then edited), and its CSS, changes and JS are scoped to that section, visitors are counted only when the section actually renders (in every arm, control included), and Claude sees only that section's HTML |
| **Rendering** | Synchronous snippet with anti-flicker and a timeout, CSS injection, declarative DOM changes applied as elements appear (MutationObserver, so it works on React/Vue/SPAs), sandboxed variation JS with `ll.waitFor` helpers |
| **Goals** | Click (one goal can cover many elements via comma-separated selectors), **point-and-click element picker on the live site** with bulk goal creation, page view, form submit, scroll depth, time on page, engagement, custom events, **revenue** |
| **Journeys** | Where visitors went after they qualified, per variation: next page, top paths, other sites they left for, pages per visitor, and an ordered **sales funnel** with lift and significance at each step. Follows visitors across your own domains (quote and checkout sites) and into your CRM (hidden `liftlab_vid` form field plus a server-to-server events API) |
| **Analytics** | Records every click (click maps and top elements per variation), exposures, page views and custom events. Exposures are mirrored into the client's own analytics: `dataLayer`, GA4 `experience_impression`, Segment "Experiment Viewed", Mixpanel `$experiment_started`, Heap, Clarity and Hotjar |
| **Statistics** | Sequential testing with always-valid mSPRT p-values and intervals (safe to check any time), fixed-horizon z-test, Bayesian P(beat control) / P(best) / expected loss, Welch's t-test for revenue per visitor, Wilson and delta-method intervals, Holm-Bonferroni correction, **SRM detection**, power and MDE, segments (device/browser/new vs returning), cumulative time series |
| **Planning** | Sample-size and duration calculator (rounded up to whole weeks), detectable-lift-by-duration, estimated days remaining, minimum-runtime guardrail against novelty and day-of-week effects, plain-English recommendation |
| **Claude AI** | **Design → code**: upload mockups and notes. Claude reads a snapshot of the live page and returns CSS, JS, declarative changes, suggested goals, a QA checklist and risks. Output is saved as an *unapproved* draft. **Case study**: a client-ready Markdown report built from the actual results |
| **QA** | Shareable 72-hour preview links (drafts included, no data recorded), `?ll_force=`, `?ll_debug=1` console logging and badge, `?ll_optout=1`, a reset-data button for QA traffic |
| **Data** | Raw event export (CSV / NDJSON / JSON, streamed, with date, type and experiment filters), assignments, conversions and results summary. API keys for warehouse pulls. Full REST API, endpoint reference at `/api/docs` |
| **Privacy & safety** | First-party cookies, optional consent mode (`liftlab.push(['consent', true])`), Do-Not-Track / GPC support, bot filtering (client and server), domain allow-list, rate limiting, conversions attributed from the server-side assignment (never the client's claim) and only after exposure, roles (admin/editor/viewer), audit log, CSRF protection, scrypt password hashing |

## Quick start

```bash
cd mvt
npm install
export LIFTLAB_ADMIN_EMAIL=you@example.com LIFTLAB_ADMIN_PASSWORD='a-long-password' \
       LIFTLAB_SECRET_KEY="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')" \
       ANTHROPIC_API_KEY=sk-ant-...
npm start                     # http://localhost:8000 (PORT or LIFTLAB_PORT to change)
```

Requires Node.js 20 or newer. Open http://localhost:8000 and sign in. Docker: `docker build -t liftlab . && docker run -p 8000:8000 --env-file .env liftlab`.

### One-command demo

```bash
cd mvt
npm run demo                  # installs deps if needed, seeds data, starts everything
```

| | URL |
|---|---|
| Dashboard (login `admin@demo.local` / `liftlab-demo`) | http://localhost:8000/ |
| Demo client site, homepage (A/B/n test) | http://localhost:8000/demo/ |
| Demo client site, pricing (multivariate test) | http://localhost:8000/demo/pricing.html |
| See what the snippet decides | add `?ll_debug=1` |
| Force a variation | `?ll_force=1:c` |

Each new browser or private window counts as a new visitor. Your clicks show up in the dashboard next to 3 weeks of simulated results. `npm run demo -- --reset` starts fresh, and `--host 0.0.0.0` lets other devices on your network join.

**Showing it to someone remotely:** expose port 8000 with a tunnel, then restart with the public URL so the snippet points there:

```bash
cloudflared tunnel --url http://localhost:8000          # or: ngrok http 8000
npm run demo -- --public-url https://<the-tunnel-url>
```

### Share the demo online (Render, nothing to install)

1. Sign in at [render.com](https://render.com) with GitHub, then choose **New → Web Service** and pick this repository.
   **Check the Branch field.** Render fills in the repository's default branch, which may not contain LiftLab. If it doesn't, the deploy fails with "Root directory mvt does not exist".
2. Fill in:
   - **Branch:** the branch with LiftLab on it
   - **Root Directory:** `mvt`
   - **Runtime:** Render usually picks **Docker** because `mvt/` contains a Dockerfile. Either runtime works:
     - **Docker:** set **Docker Command** (under Advanced, or Settings later) to `node run-demo.js --host 0.0.0.0 --no-browser --reset`. Without it the container runs the bare server with no demo data and no demo site.
     - **Node:** Build Command `npm ci`, Start Command `node run-demo.js --host 0.0.0.0 --no-browser --reset`.
   - **Instance type:** Free
3. Under **Environment Variables**, add `LIFTLAB_ADMIN_PASSWORD` (a password of your choice). With the Node runtime also add `NODE_VERSION` = `22`. Add `ANTHROPIC_API_KEY` only if you want the Claude features live, and only if you trust everyone you give the admin login to.
4. Click **Create Web Service**. After a few minutes it's live at `https://<name>.onrender.com`, with the dashboard at `/` and the demo site at `/demo/`.

Notes:
- The demo picks up Render's address and port automatically.
- When the address isn't localhost it runs in *shared mode*: it never uses the local `liftlab-demo` password (it uses yours, or a random one printed in the logs), and it refuses page snapshots from private network addresses.
- Free instances sleep after about 15 minutes without visits, and the first visit after that takes about a minute. Open it a few minutes before you present.
- Each restart reseeds the demo data, so changes made during a demo don't survive a restart.
- On a single shared address the quote funnel stays on the same domain. The two-domain hand-off is only visible when running locally.
- Give other people a **viewer** account (Admin → Users) rather than the admin login.

The same command works with any tunnel (`--public-url https://…`) if you can run one.

## Workflow

1. **Sites → New site.** Enter the client's domains.
2. **Install:** paste the `<head>` snippet (or use the GTM version, which may flicker). The install page shows when the snippet has started reporting.
3. **New experiment:** choose A/B, multivariate or split URL. Write a hypothesis.
4. **Variations:** write CSS/JS by hand, or upload a mockup and click **Generate variation**. Review the code, open a **preview link**, then **Approve** it.
   - **Target section:** paste the `data-compid` of the hero or section under test (e.g. `AllstateSnippet-a39867e0-…`). See *Section targeting* below.
5. **Goals:** add goals, or click **Open picker** to choose elements on the live site.
6. **Stats & settings:** pick the stats engine, confidence, MDE and minimum runtime. The planner shows how long the test needs.
7. **Launch**, then flip the site's **activation switch**.
8. **Results:** the recommendation banner tells you when to call the test. Stop it, pick the winner, and generate the **case study**.
9. **Export:** download raw data, or pull it with an API key.

### Section targeting

Many CMSs tag each block with an ID, for example:

```html
<main id="maincontent">
  <div data-compid="AllstateSnippet-a39867e0-0ffb-454b-a0ec-3cff60c21a52">…hero…</div>
```

Paste that value into a variation's **Target section** field. LiftLab turns it into `[data-compid="…"]`. Change the attribute per site under **Site → Settings → Section attribute** (e.g. `data-section`, `data-block-id`). You can also enter `name=value`, `#id`, `.class` or any CSS selector.

With a target set:

- **Section HTML replaces the section's markup.** Click **Load current HTML** (enter a page URL that has the section) to pull the section's current inner HTML into the box, edit it, and save. The section's own tag and `data-compid` stay, so tracking and scoping keep working. While the page is still loading the section is hidden, and the markup is swapped once the browser has parsed it, so the original never flashes. Sections rendered later by an SPA are swapped as they appear. If the section is built by JavaScript and can't be fetched, copy its HTML from your browser's inspector. Design → code can also return new section HTML for bigger redesigns.
- **CSS is scoped.** `h1 { … }` only matches an `h1` inside the section. Use `:scope` (or `&`) for the section itself. Bare `html` and `body` rules stay page-wide.
- **Declarative changes are scoped** the same way, and are applied when the section appears (after the section HTML, if any).
- **JS runs once the section exists.** Helpers: `ll.target` (the section element), `ll.find(sel)`, `ll.findAll(sel)` and `ll.within(sel, fn)`.
- **Exposure waits for the section** (up to 30 s, so it works for late-rendering SPAs). Visitors on pages without that section aren't counted. This applies to every arm. Control takes the shared target when its own field is empty, so the comparison stays fair.
- **Design → code** sends Claude only that section's HTML. Its code is written relative to the section.

The experiment-wide CSS/JS box is never scoped.

### Journeys and sales funnels

The **Journey** tab shows what each variation's visitors did *after* they qualified: the next page, the top three-step paths, the domains they reached, and the other sites they left for. Define your funnel steps there (a page URL, a custom event, a goal, or leaving for a partner site) and each step gets a rate, lift and significance per variation. The **lift by step** chart plots each variant against control across the whole journey, with intervals, in two views: *from qualifying* (where an advantage builds up or fades) and *step to step* (which step a variant actually improves). Intervals are widened for multiple variants, so a significant point never has an interval that crosses zero. Email addresses in tracked URLs (e.g. from GET forms) are redacted before storage.

To follow visitors through the whole funnel:

1. **Your other domains** (a separate quote or checkout site): install the same snippet there and list the domain under **Site settings → Funnel domains**. Links and form posts between your domains carry `?_llx=…` with the visitor ID and their variations. The receiving page adopts it within 10 minutes and removes it from the address bar.
2. **Your CRM**: add `<input type="hidden" name="liftlab_vid">` to lead forms. The snippet fills it in with the visitor's ID. (`liftlab.visitorId()` and `liftlab.decorate(url)` cover JavaScript navigation.)
3. **Later stages**, reported from your CRM or server with an API key:
   ```bash
   curl -X POST https://liftlab.example.com/api/sites/1/events \
     -H "Authorization: Bearer ll_…" -H "Content-Type: application/json" \
     -d '{"visitor_id": "<liftlab_vid>", "name": "deal_won", "value": 12000}'
   ```
   The event is used as a funnel step. If a running experiment has a custom goal with that event name, or a revenue goal, it also counts as a conversion.
4. **Other people's sites**: the snippet records the click that left your site (domain and path, no query string), but it can't see what happens on their site.

Raw data: **Export → journeys** (CSV/NDJSON) lists every step after each visitor qualified. The demo homepage's **get a quote** button opens a four-step quote funnel (vehicle → about you → coverage → price → buy) on `127.0.0.1`, a different site from `localhost` as far as the browser is concerned, so you can watch the hand-off work. The seeded data covers the same funnel.

### Tracking API (on the client site)

```html
<script>
  window.liftlab = window.liftlab || [];
  liftlab.push(['track', 'signup_completed']);          // custom goal
  liftlab.push(['revenue', 129.99, 'purchase']);        // revenue goal
  liftlab.push(['activate', 'exp12']);                  // manual activation
  liftlab.push(['consent', true]);                      // if consent mode is on
</script>
```

`window.liftlab.getVariation('exp12')` returns the visitor's variation key, and `window.liftlabOnExposure = fn` gives you a callback for any other tool.

## Production notes

* Put LiftLab behind HTTPS on its own subdomain (e.g. `tests.youragency.com`), and set `LIFTLAB_PUBLIC_URL`, `LIFTLAB_SECRET_KEY` and `LIFTLAB_SECURE_COOKIES=1`.
* Use Postgres (`LIFTLAB_DATABASE_URL=postgres://user:pass@host/liftlab`; the driver is already a dependency and tables are created on first start). SQLite (the default, a file path) is fine for low traffic.
* With Postgres you can run several processes behind a load balancer (e.g. `pm2 start src/server.js -i 4`). Visitors' browsers cache the snippet config for `LIFTLAB_SNIPPET_CACHE_SECONDS` (default 60s), so a pause or kill switch takes effect within about a minute.
* For country targeting, run behind a CDN that adds a country header (Cloudflare, CloudFront, Vercel, Fastly, App Engine).
* Sites with a strict Content-Security-Policy must allow the LiftLab origin in `script-src`/`connect-src`. Variation JS needs `'unsafe-eval'`. CSS-only and declarative-change variations don't.
* The rate limiter is per-process. Behind a load balancer, add rate limiting at the proxy as well.

## Statistics reference

* **Unit of analysis:** the visitor. A conversion counts once per visitor per goal. Revenue adds up per visitor.
* **Sequential (default):** mSPRT (Johari et al., 2017) with mixing variance τ = baseline × MDE. P-values and intervals stay valid however often you look. With several variations, Bonferroni correction is applied.
* **Frequentist:** pooled two-proportion z-test with Holm-Bonferroni correction. Only valid if you decide at the planned sample size.
* **Bayesian:** Beta(1,1) prior, Monte Carlo P(beat control), P(best) and expected loss.
* **SRM:** chi-square of the observed split against configured weights. The test is flagged at p < 0.001, and results shouldn't be trusted while it's flagged.
* **Decision rules:** no call is made until each arm has ≥100 visitors and ≥N conversions. A significant winner is reported as "trending" until the minimum runtime (7 days by default) has passed.

## Tests

```bash
npm test
```

The tests (built-in `node:test`, no extra packages) cover the stats functions against reference values, byte-for-byte bucketing parity between the browser snippet and the server, the end-to-end API flow (simulated traffic → significance → exports → API keys), MVT generation, the AI approval gate, case studies (mocked Claude), auth and CSRF.
