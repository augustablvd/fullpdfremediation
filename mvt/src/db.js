/**
 * Database access (knex): SQLite by default, Postgres in production.
 *
 * Portable conventions:
 *  - timestamps are ISO-8601 UTC strings (sortable and comparable as text)
 *  - JSON columns are TEXT, parsed/serialised in this module
 *  - booleans are stored as 0/1 integers
 */
import fs from "node:fs";
import path from "node:path";
import knexFactory from "knex";
import { settings } from "./config.js";

export let db = null;

export const now = () => new Date().toISOString();

function knexConfig(url) {
  if (/^postgres(ql)?:\/\//i.test(url)) {
    return { client: "pg", connection: url, pool: { min: 0, max: 10 } };
  }
  const file = url.replace(/^sqlite:\/\/\//, "").replace(/^sqlite:/, "");
  if (file !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  return {
    client: "better-sqlite3",
    connection: { filename: file },
    useNullAsDefault: true,
    pool: {
      min: 1,
      max: 1,
      afterCreate(conn, done) {
        conn.pragma("journal_mode = WAL");
        conn.pragma("synchronous = NORMAL");
        conn.pragma("foreign_keys = ON");
        conn.pragma("busy_timeout = 30000");
        done();
      },
    },
  };
}

export async function connect(url = settings.databaseUrl) {
  if (db) await db.destroy();
  db = knexFactory(knexConfig(url));
  await createSchema(db);
  return db;
}

export async function close() {
  if (db) await db.destroy();
  db = null;
}

export const isPostgres = () => db.client.config.client === "pg";

// ------------------------------------------------------------------ schema --
const JSON_COLS = {
  sites: ["domains", "settings"],
  experiments: ["url_rules", "audience", "factors", "settings"],
  variations: ["changes", "factor_levels"],
  goals: ["url_rules"],
  events: ["props"],
  ai_generations: ["output", "notices"],
  picker_sessions: ["selections"],
  audit_log: ["details"],
};
const BOOL_COLS = {
  sites: ["active"],
  variations: ["is_control", "ai_generated", "approved"],
  goals: ["is_primary"],
  assignments: ["is_new"],
};
const JSON_DEFAULTS = { domains: [], url_rules: [], factors: [], changes: [], factor_levels: [], notices: [], selections: [] };

async function createSchema(k) {
  const make = async (name, fn) => {
    if (!(await k.schema.hasTable(name))) await k.schema.createTable(name, fn);
  };
  await make("users", (t) => {
    t.increments("id");
    t.string("email", 255).notNullable().unique();
    t.string("name", 255).defaultTo("");
    t.string("password_hash", 255).notNullable();
    t.string("role", 20).defaultTo("admin");
    t.string("created_at", 32);
  });
  await make("api_keys", (t) => {
    t.increments("id");
    t.integer("user_id").references("users.id").onDelete("CASCADE");
    t.string("name", 255);
    t.string("prefix", 16).index();
    t.string("key_hash", 128).unique();
    t.string("created_at", 32);
    t.string("last_used_at", 32).nullable();
  });
  await make("sites", (t) => {
    t.increments("id");
    t.string("name", 255);
    t.string("site_key", 32).unique();
    t.text("domains");
    t.integer("active").defaultTo(0);
    t.text("settings");
    t.string("created_at", 32);
  });
  await make("experiments", (t) => {
    t.increments("id");
    t.integer("site_id").references("sites.id").onDelete("CASCADE").index();
    t.string("name", 255);
    t.string("type", 20).defaultTo("ab");
    t.string("allocation", 20).defaultTo("fixed");
    t.string("status", 20).defaultTo("draft").index();
    t.text("hypothesis").defaultTo("");
    t.text("description").defaultTo("");
    t.text("url_rules");
    t.text("audience");
    t.float("traffic_percent").defaultTo(100);
    t.string("exclusion_group", 64).defaultTo("");
    t.text("factors");
    t.text("settings");
    t.string("activation", 20).defaultTo("immediate");
    t.text("global_css").defaultTo("");
    t.text("global_js").defaultTo("");
    t.integer("primary_goal_id").nullable();
    t.integer("winner_variation_id").nullable();
    t.string("started_at", 32).nullable();
    t.string("ended_at", 32).nullable();
    t.string("bandit_updated_at", 32).nullable();
    t.string("created_at", 32);
    t.string("updated_at", 32);
  });
  await make("variations", (t) => {
    t.increments("id");
    t.integer("experiment_id").references("experiments.id").onDelete("CASCADE").index();
    t.string("key", 64);
    t.string("name", 255);
    t.text("description").defaultTo("");
    t.integer("is_control").defaultTo(0);
    t.float("weight").defaultTo(1);
    t.text("css").defaultTo("");
    t.text("js").defaultTo("");
    t.text("redirect_url").defaultTo("");
    t.text("html").defaultTo(""); // replaces the target section's contents
    t.text("target").defaultTo(""); // section the variation is pinned to (data attribute value or selector)
    t.text("changes");
    t.text("factor_levels");
    t.integer("ai_generated").defaultTo(0);
    t.integer("approved").defaultTo(1);
  });
  // Columns added after the first release: add them to existing databases.
  const addColumn = async (table, column, fn) => {
    if (!(await k.schema.hasColumn(table, column))) await k.schema.alterTable(table, fn);
  };
  await addColumn("variations", "target", (t) => t.text("target").defaultTo(""));
  await addColumn("variations", "html", (t) => t.text("html").defaultTo(""));
  // The single code box (HTML + <style> + <script>), stored exactly as typed. When set it
  // replaces html/css/js; the browser parses it when the variation is applied.
  await addColumn("variations", "code", (t) => t.text("code").defaultTo(""));
  await make("goals", (t) => {
    t.increments("id");
    t.integer("experiment_id").references("experiments.id").onDelete("CASCADE").index();
    t.string("name", 255);
    t.string("type", 20);
    t.text("selector").defaultTo("");
    t.text("url_rules");
    t.string("event_name", 255).defaultTo("");
    t.float("threshold").defaultTo(0);
    t.integer("is_primary").defaultTo(0);
  });
  await make("assignments", (t) => {
    t.increments("id");
    t.integer("experiment_id").references("experiments.id").onDelete("CASCADE");
    t.integer("variation_id").references("variations.id").onDelete("CASCADE");
    t.string("visitor_id", 64);
    t.string("first_seen", 32).index();
    t.string("device", 16).defaultTo("");
    t.string("browser", 32).defaultTo("");
    t.string("country", 8).defaultTo("");
    t.string("source", 128).defaultTo("");
    t.integer("is_new").defaultTo(1);
    t.unique(["experiment_id", "visitor_id"], { indexName: "uq_assignment" });
    t.index(["experiment_id", "variation_id"], "ix_assign_exp_var");
  });
  await make("conversions", (t) => {
    t.increments("id");
    t.integer("experiment_id").references("experiments.id").onDelete("CASCADE");
    t.integer("variation_id").references("variations.id").onDelete("CASCADE");
    t.integer("goal_id").references("goals.id").onDelete("CASCADE");
    t.string("visitor_id", 64);
    t.string("first_at", 32);
    t.integer("count").defaultTo(1);
    t.float("revenue").defaultTo(0);
    t.unique(["experiment_id", "goal_id", "visitor_id"], { indexName: "uq_conversion" });
    t.index(["experiment_id", "goal_id", "variation_id"], "ix_conv_exp_goal_var");
  });
  await make("events", (t) => {
    t.increments("id");
    t.integer("site_id").references("sites.id").onDelete("CASCADE");
    t.string("ts", 32);
    t.string("type", 24);
    t.string("visitor_id", 64);
    t.string("session_id", 64).defaultTo("");
    t.integer("experiment_id").nullable();
    t.integer("variation_id").nullable();
    t.integer("goal_id").nullable();
    t.text("url").defaultTo("");
    t.text("selector").defaultTo("");
    t.string("element_text", 255).defaultTo("");
    t.float("x").nullable();
    t.float("y").nullable();
    t.float("value").nullable();
    t.text("props");
    t.string("device", 16).defaultTo("");
    t.string("browser", 32).defaultTo("");
    t.string("country", 8).defaultTo("");
    t.text("referrer").defaultTo("");
    t.index(["site_id", "ts"], "ix_events_site_ts");
    t.index(["experiment_id", "type"], "ix_events_exp_type");
  });
  await make("case_studies", (t) => {
    t.increments("id");
    t.integer("experiment_id").references("experiments.id").onDelete("CASCADE").index();
    t.text("markdown");
    t.string("model", 64);
    t.string("created_at", 32);
  });
  await make("ai_generations", (t) => {
    t.increments("id");
    t.integer("experiment_id").references("experiments.id").onDelete("CASCADE").index();
    t.integer("variation_id").nullable();
    t.text("instructions").defaultTo("");
    t.text("output");
    t.text("notices");
    t.string("model", 64);
    t.string("created_at", 32);
  });
  await make("picker_sessions", (t) => {
    t.string("token", 64).primary();
    t.integer("site_id").references("sites.id").onDelete("CASCADE");
    t.text("selections");
    t.string("created_at", 32);
  });
  await make("audit_log", (t) => {
    t.increments("id");
    t.string("ts", 32).index();
    t.integer("user_id").nullable();
    t.string("action", 64);
    t.string("entity", 32);
    t.integer("entity_id").nullable();
    t.text("details");
  });
}

// ------------------------------------------------------------ row mapping --
function parseJson(text, col) {
  if (text === null || text === undefined || text === "") return col in JSON_DEFAULTS ? [] : {};
  if (typeof text !== "string") return text;
  try {
    return JSON.parse(text);
  } catch {
    return col in JSON_DEFAULTS ? [] : {};
  }
}

/** DB row -> plain object with JSON parsed and booleans as booleans. */
export function fromRow(table, row) {
  if (!row) return row;
  const out = { ...row };
  for (const c of JSON_COLS[table] || []) if (c in out) out[c] = parseJson(out[c], c);
  for (const c of BOOL_COLS[table] || []) if (c in out) out[c] = !!out[c];
  return out;
}

/** Plain object -> DB values (JSON stringified, booleans as 0/1). */
export function toRow(table, obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if ((JSON_COLS[table] || []).includes(k)) out[k] = JSON.stringify(v ?? (k in JSON_DEFAULTS ? [] : {}));
    else if ((BOOL_COLS[table] || []).includes(k)) out[k] = v ? 1 : 0;
    else out[k] = v;
  }
  return out;
}

// --------------------------------------------------------------- helpers --
export async function insert(table, obj, trx = db) {
  const rows = await trx(table).insert(toRow(table, obj)).returning("id");
  const r = rows[0];
  return typeof r === "object" ? r.id : r;
}

export async function update(table, id, obj, trx = db) {
  const values = toRow(table, obj);
  if (Object.keys(values).length) await trx(table).where({ id }).update(values);
}

export async function get(table, id, trx = db) {
  return fromRow(table, await trx(table).where({ id }).first());
}

export async function all(table, where = {}, orderBy = "id", trx = db) {
  const rows = await trx(table).where(where).orderBy(orderBy);
  return rows.map((r) => fromRow(table, r));
}

/** INSERT ... ON CONFLICT DO NOTHING. Returns true when a row was inserted. */
export async function insertIgnore(table, obj, conflictCols, trx = db) {
  const res = await trx(table).insert(toRow(table, obj)).onConflict(conflictCols).ignore().returning("id");
  return res.length > 0;
}

/** INSERT, or on conflict add the given columns to the existing row. */
export async function upsertIncrement(table, obj, conflictCols, incrementCols, trx = db) {
  const merge = {};
  for (const c of incrementCols) merge[c] = trx.raw(`??.?? + excluded.??`, [table, c, c]);
  await trx(table).insert(toRow(table, obj)).onConflict(conflictCols).merge(merge);
}

export const num = (v) => (v === null || v === undefined ? 0 : Number(v));
