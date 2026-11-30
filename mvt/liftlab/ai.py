"""Claude API integration: design-to-code for variations, and end-of-test case studies."""
from __future__ import annotations

import base64
import json
import logging

import anthropic

from .config import settings

log = logging.getLogger("liftlab.ai")

_client: anthropic.Anthropic | None = None


def client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic(max_retries=3)
    return _client


class AIError(Exception):
    pass


# Server-side refusal fallback: if a request is declined by a safety classifier,
# the API re-runs it on Anthropic's recommended fallback model in the same call.
FALLBACK_BETA = "server-side-fallback-2026-07-01"


def _call(*, system: str, content: list, max_tokens: int, effort: str, schema: dict | None = None) -> str:
    kwargs = {
        "model": settings.claude_model,
        "max_tokens": max_tokens,
        "system": system,
        "messages": [{"role": "user", "content": content}],
        "thinking": {"type": "adaptive"},
        "betas": [FALLBACK_BETA],
        "fallbacks": "default",
    }
    output_config: dict = {"effort": effort}
    if schema:
        output_config["format"] = {"type": "json_schema", "schema": schema}
    kwargs["output_config"] = output_config
    try:
        # Streaming avoids HTTP timeouts on long generations.
        with client().beta.messages.stream(**kwargs) as stream:
            msg = stream.get_final_message()
    except TypeError as e:
        # Raised by the SDK when no credential (API key, auth token or profile) can be resolved.
        if "authentication" in str(e).lower():
            raise AIError("Claude API is not configured: set ANTHROPIC_API_KEY on the LiftLab server.") from e
        raise
    except anthropic.AuthenticationError as e:
        raise AIError("Claude API credentials are missing or invalid (set ANTHROPIC_API_KEY).") from e
    except anthropic.RateLimitError as e:
        raise AIError("Claude API rate limit reached — try again shortly.") from e
    except anthropic.BadRequestError as e:
        raise AIError(f"Claude API rejected the request: {e.message}") from e
    except anthropic.APIStatusError as e:
        raise AIError(f"Claude API error ({e.status_code}).") from e
    except anthropic.APIConnectionError as e:
        raise AIError("Could not reach the Claude API.") from e

    if msg.stop_reason == "refusal":
        raise AIError("Claude declined this request.")
    if msg.stop_reason == "max_tokens":
        raise AIError("Claude's response was cut off (max_tokens). Try a smaller scope.")
    text = "".join(b.text for b in msg.content if b.type == "text")
    log.info("claude call ok: model=%s in=%s out=%s", msg.model, msg.usage.input_tokens, msg.usage.output_tokens)
    return text


# --------------------------------------------------------------------------- #
# Design → code
# --------------------------------------------------------------------------- #

DESIGN_SYSTEM = """You are a senior front-end engineer at a conversion-rate-optimisation agency. You turn \
a designer's mockup into client-side code that transforms a LIVE production page into the new design for an \
A/B test. Your code is injected by a testing snippet into a page you do not control.

How the code runs:
- `css` is injected in a <style> tag in <head> before the page renders.
- `js` runs once on DOMContentLoaded as the body of `function (ll) { ... }`. Helpers on `ll`:
  `ll.waitFor(selector, fn)` calls fn(el) for each matching element now and as they appear (use this for \
anything rendered late or by a framework); `ll.$(sel)`, `ll.$$(sel)`; `ll.track(eventName, props)` records a \
custom goal event.
- `changes` is an optional list of declarative edits applied by the snippet as elements appear \
(actions: text, html, attr, style, hide, remove, image, link, class_add, class_remove, insert_before, \
insert_after, prepend, append). Prefer `changes` for simple copy/image/link swaps; use `js` for structural work.

Engineering rules:
- Target elements with the most stable selectors in the supplied HTML (ids, data-* attributes, semantic \
structure). Avoid hashed/auto-generated class names. Scope all new CSS under a `.ll-v` prefix class you add to \
<html> from JS, or under specific selectors, so nothing leaks.
- Idempotent: running twice must not duplicate elements (check for a marker before inserting).
- Never break existing functionality: keep forms, event handlers, analytics attributes and links working. \
Move or restyle existing nodes rather than cloning interactive elements when possible.
- Responsive and accessible: keep semantic elements, alt text, focus states, colour contrast (WCAG AA).
- No external network requests, no third-party libraries, no eval, no document.write, no tracking of personal data.
- Vanilla ES2017, wrapped defensively (null checks) so a missing element never throws.
- If the mockup shows content you cannot know (e.g. new copy), use the copy visible in the design exactly.
- Be honest in `risks` about anything you could not match or that needs manual QA."""

DESIGN_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string", "description": "What the variation changes, in 1-3 sentences."},
        "css": {"type": "string"},
        "js": {"type": "string"},
        "changes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "selector": {"type": "string"},
                    "action": {"type": "string", "enum": [
                        "text", "html", "attr", "style", "hide", "remove", "image", "link", "class_add",
                        "class_remove", "insert_before", "insert_after", "prepend", "append"]},
                    "name": {"type": "string", "description": "Attribute name (attr action only), else empty."},
                    "value": {"type": "string"},
                },
                "required": ["selector", "action", "name", "value"],
                "additionalProperties": False,
            },
        },
        "selectors_used": {"type": "array", "items": {"type": "string"}},
        "suggested_goals": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "type": {"type": "string", "enum": ["click", "pageview", "form_submit", "custom"]},
                    "selector": {"type": "string"},
                },
                "required": ["name", "type", "selector"],
                "additionalProperties": False,
            },
        },
        "qa_checklist": {"type": "array", "items": {"type": "string"}},
        "risks": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["summary", "css", "js", "changes", "selectors_used", "suggested_goals", "qa_checklist", "risks"],
    "additionalProperties": False,
}

ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}


def design_to_code(*, images: list[tuple[str, bytes]], instructions: str, page_url: str,
                   page_html: str, experiment_name: str, hypothesis: str, existing_code: dict | None) -> dict:
    content: list = []
    for media_type, data in images:
        if media_type not in ALLOWED_IMAGE_TYPES:
            raise AIError(f"Unsupported image type {media_type}")
        content.append({"type": "image", "source": {
            "type": "base64", "media_type": media_type, "data": base64.standard_b64encode(data).decode()}})
    parts = [f"Experiment: {experiment_name}"]
    if hypothesis:
        parts.append(f"Hypothesis: {hypothesis}")
    if page_url:
        parts.append(f"Target page URL: {page_url}")
    if images:
        parts.append(f"The {len(images)} attached image(s) are the designer's mockup of the variation. "
                     "Match layout, hierarchy, spacing, colours, typography and copy as closely as the live page allows.")
    if instructions:
        parts.append(f"Designer / strategist notes:\n{instructions}")
    if existing_code and any(existing_code.values()):
        parts.append("Current variation code to revise (keep what still applies):\n" + json.dumps(existing_code, indent=2))
    if page_html:
        parts.append("Live page HTML (scripts/SVG removed):\n<page_html>\n" + page_html + "\n</page_html>")
    else:
        parts.append("No page HTML was provided: infer conservative, well-guarded selectors and flag them in `risks`.")
    parts.append("Produce the variation code.")
    content.append({"type": "text", "text": "\n\n".join(parts)})
    text = _call(system=DESIGN_SYSTEM, content=content, max_tokens=64000, effort="high", schema=DESIGN_SCHEMA)
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        raise AIError("Claude returned malformed JSON.") from e


# --------------------------------------------------------------------------- #
# Case study
# --------------------------------------------------------------------------- #

CASE_STUDY_SYSTEM = """You are the head of experimentation at a CRO agency writing a client-facing case study \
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
## Appendix: Statistical Detail (p-values, intervals, power, SRM check)"""


def case_study(payload: dict) -> str:
    content = [{"type": "text", "text": (
        "Write the case study for this experiment. Data:\n<experiment_data>\n"
        + json.dumps(payload, indent=2, default=str) + "\n</experiment_data>")}]
    return _call(system=CASE_STUDY_SYSTEM, content=content, max_tokens=32000, effort="high").strip()
