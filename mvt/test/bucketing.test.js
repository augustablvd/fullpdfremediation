import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { bucket, chooseVariation, murmurhash3_32 } from "../src/bucketing.js";
import { RUNTIME_PATH } from "../src/snippet.js";

test("known MurmurHash3 vectors", () => {
  assert.equal(murmurhash3_32(""), 0);
  assert.equal(murmurhash3_32("hello"), 0x248bfa47);
  assert.equal(murmurhash3_32("The quick brown fox jumps over the lazy dog"), 0x2e4ff723);
});

test("distribution is even", () => {
  const counts = [0, 0];
  for (let i = 0; i < 20000; i++) counts[chooseVariation(`visitor-${i}`, 42, [50, 50])]++;
  assert.ok(Math.abs(counts[0] - counts[1]) < 600, String(counts));
});

test("browser snippet and server bucket identically", () => {
  const src = fs.readFileSync(RUNTIME_PATH, "utf8");
  const fn = src.slice(src.indexOf("function murmur("), src.indexOf("function bucket("));
  const ctx = vm.createContext({});
  vm.runInContext(fn, ctx);
  const keys = Array.from({ length: 300 }, (_, i) => `v${i}:${i % 7}`).concat(["héllo wörld:1", "日本語:2", "a:b:c"]);
  for (const k of keys) assert.equal(ctx.murmur(k, 0) >>> 0, murmurhash3_32(k), k);
  assert.equal(bucket("abc", "1"), murmurhash3_32("abc:1") % 10000);
});
