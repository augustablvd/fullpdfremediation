/** SSRF-safe fetch of a client's page so Claude can see the real DOM it is editing. */
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { settings } from "./config.js";

export const MAX_BYTES = 3 * 1024 * 1024;
export const MAX_CHARS_FOR_MODEL = 180000; // ~45k tokens of cleaned HTML

export class FetchError extends Error {}

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(addr, prefix, "ipv4");
for (const [addr, prefix] of [
  ["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["100::", 64], ["2001:db8::", 32],
  ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) blocked.addSubnet(addr, prefix, "ipv6");

export function isPrivateAddress(ip) {
  const family = net.isIPv6(ip) ? "ipv6" : "ipv4";
  if (family === "ipv6" && ip.toLowerCase().startsWith("::ffff:")) {
    const v4 = ip.slice(7);
    if (net.isIPv4(v4)) return blocked.check(v4, "ipv4");
  }
  return blocked.check(ip, family);
}

/**
 * DNS lookup used by the HTTP client itself, so the address that is checked is
 * the address that is connected to (no DNS-rebinding window).
 */
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(new FetchError(`Cannot resolve ${hostname}`));
    if (!settings.allowPrivateFetch && addresses.some((a) => isPrivateAddress(a.address))) {
      return callback(new FetchError("Refusing to fetch a private/internal address"));
    }
    if (options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function getOnce(url) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.get(url, {
      lookup: safeLookup,
      timeout: 15000,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LiftLabSnapshot/1.0)", Accept: "text/html,application/xhtml+xml" },
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return resolve({ redirect: new URL(res.headers.location, url) });
      }
      if (res.statusCode >= 400) {
        res.resume();
        return reject(new FetchError(`HTTP ${res.statusCode} fetching page`));
      }
      const chunks = [];
      let size = 0;
      res.on("data", (c) => {
        size += c.length;
        if (size > MAX_BYTES) {
          req.destroy();
          reject(new FetchError("Page is larger than 3 MB"));
        } else chunks.push(c);
      });
      res.on("end", () => {
        const m = /charset=([\w-]+)/i.exec(res.headers["content-type"] || "");
        let charset = (m ? m[1] : "utf-8").toLowerCase();
        if (!Buffer.isEncoding(charset)) charset = "utf8";
        resolve({ body: Buffer.concat(chunks).toString(charset) });
      });
      res.on("error", (e) => reject(new FetchError(`Could not fetch page: ${e.message}`)));
    });
    req.on("timeout", () => req.destroy(new FetchError("Timed out fetching page")));
    req.on("error", (e) => reject(e instanceof FetchError ? e : new FetchError(`Could not fetch page: ${e.message}`)));
  });
}

export async function fetchHtml(rawUrl, maxRedirects = 4) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new FetchError("Only http(s) URLs are allowed");
  }
  for (let i = 0; i <= maxRedirects; i++) {
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname) throw new FetchError("Only http(s) URLs are allowed");
    // Node skips the DNS lookup (and so safeLookup's check) for IP-literal hosts: check them here.
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(literal) && !settings.allowPrivateFetch && isPrivateAddress(literal)) {
      throw new FetchError("Refusing to fetch a private/internal address");
    }
    const res = await getOnce(url);
    if (res.redirect) {
      url = res.redirect;
      continue;
    }
    return res.body;
  }
  throw new FetchError("Too many redirects");
}

/**
 * Remove noise the model doesn't need (scripts, inline SVG, base64 blobs).
 * Returns [html, notices]; if still too large, the page is cut and a notice says so.
 */
export function cleanHtml(html) {
  const notices = [];
  let out = html.replace(/<!--[\s\S]*?-->/g, "");
  out = out.replace(/<(script|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  out = out.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "<style>/* removed */</style>");
  out = out.replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]{100,}/g, "data:...");
  out = out.replace(/\s{2,}/g, " ");
  if (out.length > MAX_CHARS_FOR_MODEL) {
    notices.push(`The page HTML is ${out.length.toLocaleString("en-US")} characters after cleaning; only the first ` +
      `${MAX_CHARS_FOR_MODEL.toLocaleString("en-US")} were sent to Claude. For best results paste the HTML of the ` +
      "section you are changing into 'Page HTML'.");
    out = out.slice(0, MAX_CHARS_FOR_MODEL);
  }
  return [out, notices];
}
