import crypto from "node:crypto";
import { settings } from "./config.js";
import { db, fromRow, insert, now } from "./db.js";
import { HttpError } from "./http.js";

export const SESSION_COOKIE = "ll_session";
export const SESSION_TTL = 14 * 24 * 3600;
export const ROLE_RANK = { viewer: 0, editor: 1, admin: 2 };

// ---------------------------------------------------------------- passwords --
const SCRYPT = { N: 2 ** 14, r: 8, p: 1 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(password, salt, 32, SCRYPT);
  return `scrypt$${salt.toString("base64")}$${dk.toString("base64")}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, saltB64, dkB64] = String(stored).split("$");
    if (algo !== "scrypt") return false;
    const expected = Buffer.from(dkB64, "base64");
    const dk = crypto.scryptSync(String(password), Buffer.from(saltB64, "base64"), expected.length, SCRYPT);
    return crypto.timingSafeEqual(dk, expected);
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------- signing --
export const hmacHex = (payload) => crypto.createHmac("sha256", settings.secretKey).update(payload).digest("hex");

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function makeSessionToken(userId) {
  const payload = `${userId}:${Math.floor(Date.now() / 1000) + SESSION_TTL}`;
  return Buffer.from(payload).toString("base64url") + "." + hmacHex(payload);
}

export function readSessionToken(token) {
  try {
    const i = token.lastIndexOf(".");
    if (i < 0) return null;
    const payload = Buffer.from(token.slice(0, i), "base64url").toString();
    if (!safeEqual(token.slice(i + 1), hmacHex(payload))) return null;
    const [userId, exp] = payload.split(":").map(Number);
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return null;
    return userId;
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------- API keys --
export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export function newApiKey() {
  const raw = "ll_" + crypto.randomBytes(32).toString("base64url");
  return { raw, prefix: raw.slice(0, 10), digest: sha256(raw) };
}

export function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function resolveUser(req) {
  const auth = req.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const key = await db("api_keys").where({ key_hash: sha256(auth.slice(7).trim()) }).first();
    if (!key) throw new HttpError(401, "Invalid API key");
    await db("api_keys").where({ id: key.id }).update({ last_used_at: now() });
    const user = await db("users").where({ id: key.user_id }).first();
    if (!user) throw new HttpError(401, "Invalid API key");
    return user;
  }
  const token = parseCookies(req.get("cookie"))[SESSION_COOKIE];
  const userId = token ? readSessionToken(token) : null;
  const user = userId ? await db("users").where({ id: userId }).first() : null;
  if (!user) throw new HttpError(401, "Not authenticated");
  // CSRF defence for cookie-authenticated writes: require a custom header,
  // which cross-site forms cannot send without a CORS preflight.
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.get("x-liftlab") !== "1") {
    throw new HttpError(403, "Missing X-LiftLab header");
  }
  return user;
}

/** Express middleware: authenticate, then require at least `role`. */
export function requireRole(role = "viewer") {
  return async (req, _res, next) => {
    const user = await resolveUser(req);
    if ((ROLE_RANK[user.role] ?? -1) < ROLE_RANK[role]) throw new HttpError(403, `Requires ${role} role`);
    req.user = user;
    next();
  };
}

export const auth = requireRole("viewer");

export async function audit(user, action, entity, entityId, details = {}, trx = db) {
  await insert("audit_log", {
    ts: now(), user_id: user ? user.id : null, action, entity, entity_id: entityId ?? null, details,
  }, trx);
}

export { fromRow };
