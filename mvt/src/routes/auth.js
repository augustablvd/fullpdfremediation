import { Router } from "express";
import { settings } from "../config.js";
import { db, fromRow, insert, now } from "../db.js";
import { bad, HttpError, intParam, notFound, reqStr, str } from "../http.js";
import {
  audit, auth, hashPassword, makeSessionToken, newApiKey, requireRole, SESSION_COOKIE, SESSION_TTL, verifyPassword,
} from "../security.js";

const router = Router();
const me = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

function cookieOptions() {
  return { httpOnly: true, sameSite: "lax", secure: settings.secureCookies, path: "/" };
}

router.post("/auth/login", async (req, res) => {
  const email = reqStr(req.body, "email").trim().toLowerCase();
  const password = reqStr(req.body, "password");
  const user = await db("users").where({ email }).first();
  if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, "Invalid email or password");
  res.cookie(SESSION_COOKIE, makeSessionToken(user.id), { ...cookieOptions(), maxAge: SESSION_TTL * 1000 });
  res.json(me(user));
});

router.post("/auth/logout", (_req, res) => {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
  res.json({ ok: true });
});

router.get("/auth/me", auth, (req, res) => res.json(me(req.user)));

router.post("/auth/password", auth, async (req, res) => {
  const current = reqStr(req.body, "current_password");
  const next = reqStr(req.body, "new_password");
  if (!verifyPassword(current, req.user.password_hash)) throw bad("Current password is wrong");
  if (next.length < 10) throw bad("Use at least 10 characters");
  await db("users").where({ id: req.user.id }).update({ password_hash: hashPassword(next) });
  await audit(req.user, "password.change", "user", req.user.id);
  res.json({ ok: true });
});

// ------------------------------------------------------------------- users --
router.get("/users", requireRole("admin"), async (_req, res) => {
  const users = await db("users").orderBy("id");
  res.json(users.map((u) => ({ ...me(u), created_at: u.created_at })));
});

router.post("/users", requireRole("admin"), async (req, res) => {
  const email = reqStr(req.body, "email").trim().toLowerCase();
  const password = reqStr(req.body, "password");
  const role = str(req.body, "role", "editor");
  const name = str(req.body, "name", "");
  if (!["admin", "editor", "viewer"].includes(role)) throw bad("Invalid role");
  if (password.length < 10) throw bad("Password must be at least 10 characters");
  if (await db("users").where({ email }).first()) throw new HttpError(409, "User exists");
  const id = await insert("users", { email, name, role, password_hash: hashPassword(password), created_at: now() });
  await audit(req.user, "user.create", "user", id, { email, role });
  res.json({ id, email, name, role });
});

router.delete("/users/:id", requireRole("admin"), async (req, res) => {
  const id = intParam(req.params.id);
  if (id === req.user.id) throw bad("You cannot delete yourself");
  if (!(await db("users").where({ id }).del())) throw notFound();
  await audit(req.user, "user.delete", "user", id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- API keys --
router.get("/keys", auth, async (req, res) => {
  const keys = await db("api_keys").where({ user_id: req.user.id }).orderBy("id");
  res.json(keys.map((k) => ({ id: k.id, name: k.name, prefix: k.prefix, created_at: k.created_at, last_used_at: k.last_used_at })));
});

router.post("/keys", requireRole("editor"), async (req, res) => {
  const name = reqStr(req.body, "name");
  const { raw, prefix, digest } = newApiKey();
  const id = await insert("api_keys", { user_id: req.user.id, name, prefix, key_hash: digest, created_at: now() });
  await audit(req.user, "apikey.create", "api_key", id, { name });
  res.json({ id, name, prefix, key: raw, note: "Store this key now — it will not be shown again." });
});

router.delete("/keys/:id", auth, async (req, res) => {
  const id = intParam(req.params.id);
  if (!(await db("api_keys").where({ id, user_id: req.user.id }).del())) throw notFound();
  await audit(req.user, "apikey.delete", "api_key", id);
  res.json({ ok: true });
});

router.get("/audit", requireRole("admin"), async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 200, 1000);
  const rows = await db("audit_log").orderBy("id", "desc").limit(limit);
  const emails = new Map((await db("users").select("id", "email")).map((u) => [u.id, u.email]));
  res.json(rows.map((r) => {
    const a = fromRow("audit_log", r);
    return { id: a.id, ts: a.ts, user: emails.get(a.user_id) || "system", action: a.action, entity: a.entity,
      entity_id: a.entity_id, details: a.details };
  }));
});

export default router;
