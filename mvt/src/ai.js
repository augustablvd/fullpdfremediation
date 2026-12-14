/** Claude API integration: design-to-code for variations, and end-of-test case studies. */
import Anthropic from "@anthropic-ai/sdk";
import { settings } from "./config.js";

export class AIError extends Error {}

let client = null;
function getClient() {
  // Credentials come from the environment (ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN).
  if (!client) client = new Anthropic({ maxRetries: 3 });
  return client;
}

// Server-side refusal fallback: if a request is declined by a safety classifier,
// the API re-runs it on Anthropic's recommended fallback model in the same call.
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

async function call({ system, content, maxTokens, effort, schema = null }) {
  const outputConfig = { effort };
  if (schema) outputConfig.format = { type: "json_schema", schema };
  let msg;
  try {
    // Streaming avoids HTTP timeouts on long generations.
    const stream = getClient().beta.messages.stream({
      model: settings.claudeModel,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content }],
      thinking: { type: "adaptive" },
      output_config: outputConfig,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
    });
    msg = await stream.finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.CredentialsError) {
      throw new AIError("Claude API is not configured: set ANTHROPIC_API_KEY on the LiftLab server.");
    }
    if (e instanceof Anthropic.AuthenticationError) {
      throw new AIError("Claude API credentials are missing or invalid (set ANTHROPIC_API_KEY).");
    }
    if (e instanceof Anthropic.RateLimitError) throw new AIError("Claude API rate limit reached — try again shortly.");
    if (e instanceof Anthropic.BadRequestError) throw new AIError(`Claude API rejected the request: ${e.message}`);
    if (e instanceof Anthropic.APIConnectionError) throw new AIError("Could not reach the Claude API.");
    if (e instanceof Anthropic.APIError) throw new AIError(`Claude API error (${e.status}).`);
    throw e;
  }
  if (msg.stop_reason === "refusal") throw new AIError("Claude declined this request.");
  if (msg.stop_reason === "max_tokens") throw new AIError("Claude's response was cut off (max_tokens). Try a smaller scope.");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  console.log(`[liftlab] claude call ok: model=${msg.model} in=${msg.usage.input_tokens} out=${msg.usage.output_tokens}`);
  return text;
}

// --------------------------------------------------------------------------- //
// Design → code
// --------------------------------------------------------------------------- //

export const DESIGN_SYSTEM = `You are a senior front-end engineer at a conversion-rate-optimisation agency. You turn \
a designer's mockup into client-side code that transforms a LIVE production page into the new design for an \
A/B test. Your code is injected by a testing snippet into a page you do not control.

How the code runs:
- \`css\` is injected in a <style> tag in <head> before the page renders.
- \`js\` runs once on DOMContentLoaded as the body of \`function (ll) { ... }\`. Helpers on \`ll\`:
  \`ll.waitFor(selector, fn)\` calls fn(el) for each matching element now and as they appear (use this for \
anything rendered late or by a framework); \`ll.$(sel)\`, \`ll.$$(sel)\`; \`ll.track(eventName, props)\` records a \
custom goal event.
- \`changes\` is an optional list of declarative edits applied by the snippet as elements appear \
(actions: text, html, attr, style, hide, remove, image, link, class_add, class_remove, insert_before, \
insert_after, prepend, append). Prefer \`changes\` for simple copy/image/link swaps; use \`js\` for structural work.

Engineering rules:
- Target elements with the most stable selectors in the supplied HTML (ids, data-* attributes, semantic \
structure). Avoid hashed/auto-generated class names. Scope all new CSS under a \`.ll-v\` prefix class you add to \
<html> from JS, or under specific selectors, so nothing leaks.
- Idempotent: running twice must not duplicate elements (check for a marker before inserting).
- Never break existing functionality: keep forms, event handlers, analytics attributes and links working. \
Move or restyle existing nodes rather than cloning interactive elements when possible.
- Responsive and accessible: keep semantic elements, alt text, focus states, colour contrast (WCAG AA).
- No external network requests, no third-party libraries, no eval, no document.write, no tracking of personal data.
- Vanilla ES2017, wrapped defensively (null checks) so a missing element never throws.
- If the mockup shows content you cannot know (e.g. new copy), use the copy visible in the design exactly.
- Be honest in \`risks\` about anything you could not match or that needs manual QA.

Target section (when one is given):
- The variation is pinned to ONE section of the page, identified by a selector such as \`[data-compid="…"]\`.
  You will be given only that section's HTML. Change only that section.
- The snippet scopes your code to the section automatically: every CSS selector and every \`changes\`
  selector is prefixed with the section selector, so write them RELATIVE to the section (e.g. \`h1\`, \`.cta\`).
  To style the section element itself use \`:scope\`. Don't repeat the section selector yourself.
- \`js\` runs once the section exists, with \`ll.target\` = the section element. Use \`ll.find(sel)\` /
  \`ll.findAll(sel)\` to query inside it and \`ll.within(sel, fn)\` to wait for late-rendered children.
- \`html\`: for a redesign that restructures the section, return the section's complete new INNER HTML here
  (everything inside the section element, not the element itself). The snippet swaps it in before the section
  is shown, then applies \`css\`, \`changes\` and \`js\` to the new markup. Keep the ids, form names/actions,
  links and data-* attributes that the page's scripts and analytics rely on. For small edits (copy, colours,
  one image), leave \`html\` empty and use \`css\`/\`changes\` instead.
- Without a target section, always return \`html\` as an empty string.`;

export const CHANGE_ACTIONS = ["text", "html", "attr", "style", "hide", "remove", "image", "link", "class_add",
  "class_remove", "insert_before", "insert_after", "prepend", "append"];

export const DESIGN_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "What the variation changes, in 1-3 sentences." },
    css: { type: "string" },
    js: { type: "string" },
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          selector: { type: "string" },
          action: { type: "string", enum: CHANGE_ACTIONS },
          name: { type: "string", description: "Attribute name (attr action only), else empty." },
          value: { type: "string" },
        },
        required: ["selector", "action", "name", "value"],
        additionalProperties: false,
      },
    },
    selectors_used: { type: "array", items: { type: "string" } },
    suggested_goals: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          type: { type: "string", enum: ["click", "pageview", "form_submit", "custom"] },
          selector: { type: "string" },
        },
        required: ["name", "type", "selector"],
        additionalProperties: false,
      },
    },
    html: { type: "string" },
    qa_checklist: { type: "array", items: { type: "string" } },
    risks: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "html", "css", "js", "changes", "selectors_used", "suggested_goals", "qa_checklist", "risks"],
  additionalProperties: false,
};

export const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/** images: [{ mediaType, data: Buffer }] */
async function designToCode({ images, instructions, pageUrl, pageHtml, experimentName, hypothesis, existingCode, targetSelector = "" }) {
  const content = [];
  for (const img of images) {
    if (!ALLOWED_IMAGE_TYPES.has(img.mediaType)) throw new AIError(`Unsupported image type ${img.mediaType}`);
    content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data.toString("base64") } });
  }
  const parts = [`Experiment: ${experimentName}`];
  if (hypothesis) parts.push(`Hypothesis: ${hypothesis}`);
  if (pageUrl) parts.push(`Target page URL: ${pageUrl}`);
  if (targetSelector) {
    parts.push(`Target section: ${targetSelector}\nChange only this section; write selectors relative to it (they are scoped automatically).`);
  }
  if (images.length) {
    parts.push(`The ${images.length} attached image(s) are the designer's mockup of the variation. ` +
      "Match layout, hierarchy, spacing, colours, typography and copy as closely as the live page allows.");
  }
  if (instructions) parts.push(`Designer / strategist notes:\n${instructions}`);
  if (existingCode && Object.values(existingCode).some((v) => (Array.isArray(v) ? v.length : v))) {
    parts.push("Current variation code to revise (keep what still applies):\n" + JSON.stringify(existingCode, null, 2));
  }
  if (pageHtml) {
    parts.push((targetSelector ? "Target section HTML" : "Live page HTML") +
      " (scripts/SVG removed):\n<page_html>\n" + pageHtml + "\n</page_html>");
  }
  else parts.push("No page HTML was provided: infer conservative, well-guarded selectors and flag them in `risks`.");
  parts.push("Produce the variation code.");
  content.push({ type: "text", text: parts.join("\n\n") });
  const text = await call({ system: DESIGN_SYSTEM, content, maxTokens: 64000, effort: "high", schema: DESIGN_SCHEMA });
  try {
    return JSON.parse(text);
  } catch {
    throw new AIError("Claude returned malformed JSON.");
  }
}

// --------------------------------------------------------------------------- //
// Case study
// --------------------------------------------------------------------------- //

export const CASE_STUDY_SYSTEM = `You are the head of experimentation at a CRO agency writing a client-facing case study \
for a completed A/B or multivariate test. Your readers are marketing leaders and executives; a statistician \
will also read it, so every number must be exactly what the data says.

Rules:
- Use only the numbers in the supplied JSON. Never invent figures, revenue projections, or context that is not \
given. If you extrapolate (e.g. annualised impact), show the formula and the assumptions inline and label it an estimate.
- Respect the statistics: if the result is not significant, say so plainly and frame it as a learning, not a \
win. Mention sample-ratio-mismatch or data-quality warnings if present. Distinguish the primary goal from \
secondary goals, and treat segment results as exploratory.
- Format percentages to one decimal place; relative lift is "x% relative", absolute differences are \
"percentage points".
- Write in clear business prose with Markdown headings, short paragraphs and tables where they help.

Structure:
# <Compelling, accurate title>
**Summary box** (bullet list: Result, Primary metric lift with confidence, Visitors, Duration, Recommendation)
## Background & Hypothesis
## What We Tested (each variation; for MVT, the factors and levels)
## Methodology (targeting, traffic split, statistical engine & confidence threshold, runtime, sample size vs plan)
## Results (primary goal table, then secondary goals; revenue if present)
## Analysis & Insights (why it likely worked or didn't; MVT factor contributions; segment observations as exploratory)
## Recommendations & Next Steps (implementation, follow-up test ideas with hypotheses)
## Appendix: Statistical Detail (p-values, intervals, power, SRM check)`;

async function caseStudy(payload) {
  const content = [{
    type: "text",
    text: "Write the case study for this experiment. Data:\n<experiment_data>\n" +
      JSON.stringify(payload, null, 2) + "\n</experiment_data>",
  }];
  return (await call({ system: CASE_STUDY_SYSTEM, content, maxTokens: 32000, effort: "high" })).trim();
}

/** Indirection so tests can substitute the Claude calls. */
export const ai = { designToCode, caseStudy };
