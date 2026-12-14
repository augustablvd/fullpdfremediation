/**
 * Deterministic bucketing — identical to the snippet's in-browser code.
 *
 * A visitor's bucket is a pure function of (visitorId, experimentId), so
 * assignment is sticky across pages and server re-computation without a lookup
 * table. MurmurHash3 x86 32-bit over UTF-8 bytes.
 */
export const BUCKETS = 10000;

export function murmurhash3_32(key, seed = 0) {
  const data = Buffer.from(String(key), "utf8");
  const len = data.length;
  let h = seed >>> 0;
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  const rounded = len & ~3;
  for (let i = 0; i < rounded; i += 4) {
    let k = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24);
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  let k = 0;
  const tail = len & 3;
  if (tail === 3) k ^= data[rounded + 2] << 16;
  if (tail >= 2) k ^= data[rounded + 1] << 8;
  if (tail >= 1) {
    k ^= data[rounded];
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
  }
  h ^= len;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export const bucket = (visitorId, salt) => murmurhash3_32(`${visitorId}:${salt}`) % BUCKETS;

export const inTraffic = (visitorId, experimentId, trafficPercent) =>
  bucket(visitorId, `${experimentId}:traffic`) < trafficPercent * 100;

/** Index of the variation for this visitor given relative weights. */
export function chooseVariation(visitorId, experimentId, weights) {
  const total = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (total <= 0) return 0;
  const point = (bucket(visitorId, String(experimentId)) / BUCKETS) * total;
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] <= 0) continue;
    acc += weights[i];
    if (point < acc) return i;
  }
  return weights.length - 1;
}
