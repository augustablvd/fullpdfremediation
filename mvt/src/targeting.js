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

/** The contents of an element's outer HTML (drops its own opening and closing tags). */
export function innerHtml(outer) {
  const open = /^<[^>]*>/.exec(outer);
  if (!open) return outer;
  const rest = outer.slice(open[0].length);
  const close = /<\/[a-zA-Z][\w:-]*\s*>\s*$/.exec(rest);
  return close ? rest.slice(0, close.index) : rest;
}

/** Remove the indentation shared by every line, so loaded markup is pleasant to edit. */
export function dedent(text) {
  const lines = text.replace(/^\s*\n/, "").replace(/\s+$/, "").split("\n");
  const indents = lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)[0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(Math.min(cut, /^[ \t]*/.exec(l)[0].length))).join("\n");
}

const JS_TYPE = /^\s*(?:text\/javascript|application\/javascript|module)?\s*$/i;

/**
 * Split one Adobe Target–style code block into the parts the runtime applies:
 *   <style>…</style>              -> css (scoped to the target section by the runtime)
 *   <script>…</script>            -> js  (runs after the HTML is in place, with the ll helpers)
 *   <script src="…"></script>     -> js  ll.loadScript("…")
 *   everything else               -> html (replaces the target section's contents)
 * If the markup is the target section itself (its wrapper tag was pasted too), only its
 * contents are kept: the section's own tag stays on the page.
 */
export function splitCode(code, selector = "") {
  const css = [], js = [];
  let html = String(code || "").replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
  html = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_m, body) => { css.push(dedent(body)); return ""; });
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (m, attrs, body) => {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs);
    if (type && !JS_TYPE.test(type[1])) return m;  // JSON-LD, templates…: leave in the markup
    const src = /\bsrc\s*=\s*["']?([^"'\s>]+)/i.exec(attrs);
    if (src) js.push(`ll.loadScript(${JSON.stringify(src[1])});`);
    if (body.trim()) js.push(dedent(body));
    return "";
  });
  html = html.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").trim();
  if (html && selector && extractSection(html, selector) === html) html = dedent(innerHtml(html));
  return { html: html.trim() ? dedent(html) : "", css: css.filter(Boolean).join("\n\n"), js: js.filter(Boolean).join("\n\n") };
}

/** The reverse of splitCode: how a variation's html/css/js read in the single code box. */
export function combineCode({ html = "", css = "", js = "" } = {}) {
  const parts = [];
  if (html.trim()) parts.push(html.trim());
  if (css.trim()) parts.push(`<style>\n${css.trim()}\n</style>`);
  if (js.trim()) parts.push(`<script>\n${js.trim()}\n</script>`);
  return parts.join("\n\n");
}
