import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LIFTLAB_SECRET_KEY = "test-secret";
process.env.LIFTLAB_ADMIN_EMAIL = "admin@test.local";
process.env.LIFTLAB_ADMIN_PASSWORD = "correct-horse-battery";
process.env.LIFTLAB_RATE_LIMIT_PER_MIN = "100000";

const { reloadSettings } = await import("../src/config.js");
const db = await import("../src/db.js");
const { createApp, initAdmin } = await import("../src/app.js");
const { invalidate } = await import("../src/snippet.js");

/** Minimal HTTP client with a cookie jar, like a browser session. */
export class Client {
  constructor(base) {
    this.base = base;
    this.cookies = {};
    this.headers = {};
  }

  clearCookies() {
    this.cookies = {};
  }

  async request(method, url, { json, body, headers = {} } = {}) {
    const h = { ...this.headers, ...headers };
    const jar = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
    if (jar) h.cookie = jar;
    let payload = body;
    if (json !== undefined) {
      payload = JSON.stringify(json);
      h["content-type"] ||= "application/json";
    }
    const res = await fetch(this.base + url, { method, headers: h, body: payload, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      const v = pair.slice(i + 1);
      if (v) this.cookies[pair.slice(0, i)] = v;
      else delete this.cookies[pair.slice(0, i)];
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch { /* not JSON */ }
    return { status: res.status, text, json: data, headers: res.headers };
  }

  get(url, opts) { return this.request("GET", url, opts); }
  post(url, json, opts = {}) { return this.request("POST", url, { ...opts, json }); }
  patch(url, json, opts = {}) { return this.request("PATCH", url, { ...opts, json }); }
  put(url, json, opts = {}) { return this.request("PUT", url, { ...opts, json }); }
  del(url, opts) { return this.request("DELETE", url, opts); }
}

/** Fresh database + server on an ephemeral port, logged in as admin. */
export async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "liftlab-test-"));
  // Set LIFTLAB_TEST_DATABASE_URL=postgres://… to run the suite against Postgres (it is wiped per test).
  const pgUrl = process.env.LIFTLAB_TEST_DATABASE_URL;
  process.env.LIFTLAB_DATABASE_URL = pgUrl || path.join(dir, "test.db");
  reloadSettings();
  if (pgUrl) {
    const k = (await import("knex")).default({ client: "pg", connection: pgUrl });
    await k.raw("drop schema public cascade; create schema public;");
    await k.destroy();
  }
  await db.connect();
  await initAdmin();
  invalidate();
  const server = await new Promise((resolve) => {
    const s = createApp().listen(0, "127.0.0.1", () => resolve(s));
  });
  const client = new Client(`http://127.0.0.1:${server.address().port}`);
  const r = await client.post("/api/auth/login", { email: "admin@test.local", password: "correct-horse-battery" });
  if (r.status !== 200) throw new Error(r.text);
  client.headers["X-LiftLab"] = "1";
  const teardown = async () => {
    await new Promise((res) => server.close(res));
    await db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { client, teardown };
}
