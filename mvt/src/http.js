/** Small HTTP helpers shared by the route modules. */

export class HttpError extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

export const bad = (msg) => new HttpError(400, msg);
export const notFound = (msg = "Not found") => new HttpError(404, msg);

/** Parse an integer path/query parameter or fail with 400/404. */
export function intParam(value, name = "id") {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new HttpError(404, `Invalid ${name}`);
  return n;
}

// Body field readers: tolerant of missing fields, strict about types.
export function str(body, key, fallback = "") {
  const v = body?.[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== "string") throw bad(`${key} must be a string`);
  return v;
}

export function reqStr(body, key) {
  const v = body?.[key];
  if (typeof v !== "string") throw bad(`${key} is required`);
  return v;
}

export function numField(body, key, fallback) {
  const v = body?.[key];
  if (v === undefined || v === null || v === "") {
    if (fallback === undefined) throw bad(`${key} is required`);
    return fallback;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${key} must be a number`);
  return n;
}

export function arr(body, key, fallback = []) {
  const v = body?.[key];
  if (v === undefined || v === null) return fallback;
  if (!Array.isArray(v)) throw bad(`${key} must be a list`);
  return v;
}

export function obj(body, key, fallback = {}) {
  const v = body?.[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== "object" || Array.isArray(v)) throw bad(`${key} must be an object`);
  return v;
}

export const has = (body, key) => body && Object.prototype.hasOwnProperty.call(body, key);

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
