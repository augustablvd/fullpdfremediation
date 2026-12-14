/**
 * Section targeting: a variation can be pinned to one section of the page,
 * identified by a data attribute (e.g. data-compid="AllstateSnippet-…") or any CSS selector.
 */

export const DEFAULT_TARGET_ATTRIBUTE = "data-compid";

const cssString = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/**
 * Turn what the user pasted into a CSS selector.
 *   AllstateSnippet-a398…            -> [data-compid="AllstateSnippet-a398…"]
 *   data-compid="AllstateSnippet-…"  -> [data-compid="AllstateSnippet-…"]
 *   #hero, .promo, [data-x="y"] …    -> unchanged (already a selector)
 */
export function targetSelector(raw, attribute = DEFAULT_TARGET_ATTRIBUTE) {
  const value = String(raw || "").trim();
  if (!value) return "";
  const attr = /^[A-Za-z_][\w-]*$/.test(attribute || "") ? attribute : DEFAULT_TARGET_ATTRIBUTE;
  const pair = /^([A-Za-z_][\w-]*)\s*=\s*["']?([^"']+?)["']?$/.exec(value);
  if (pair) return `[${pair[1]}=${cssString(pair[2])}]`;
  if (/^[[#.]/.test(value) || /[\s>+~:()*,]/.test(value)) return value;
  return `[${attr}=${cssString(value)}]`;
}

/** The [name, value] an attribute/id selector matches, if it is that simple. */
function simpleMatch(selector) {
  let m = /^\[\s*([\w-]+)\s*=\s*["']([^"']+)["']\s*\]$/.exec(selector);
  if (m) return [m[1], m[2]];
  m = /^#([\w-]+)$/.exec(selector);
  if (m) return ["id", m[1]];
  return null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/**
 * Pull one section's outer HTML out of a page, so Claude sees exactly the part
 * being tested. Supports [attr="value"] and #id selectors; returns null otherwise
 * or when the element isn't in the HTML.
 */
export function extractSection(html, selector) {
  const match = simpleMatch(selector);
  if (!match) return null;
  const [name, value] = match;
  const attrRe = new RegExp(`<([a-zA-Z][\\w-]*)\\b[^>]*\\s${escapeRe(name)}\\s*=\\s*(["'])${escapeRe(value)}\\2[^>]*>`, "i");
  const open = attrRe.exec(html);
  if (!open) return null;
  const tag = open[1].toLowerCase();
  const start = open.index;
  if (VOID.has(tag) || open[0].endsWith("/>")) return open[0];
  const tagRe = new RegExp(`<(/?)${escapeRe(tag)}\\b[^>]*>`, "gi");
  tagRe.lastIndex = start + open[0].length;
  let depth = 1;
  for (let m = tagRe.exec(html); m; m = tagRe.exec(html)) {
    if (m[0].endsWith("/>")) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start); // unclosed: return the rest
}
