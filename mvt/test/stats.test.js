import assert from "node:assert/strict";
import { test } from "node:test";
import * as stats from "../src/stats.js";

const close = (a, b, tol) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b} (±${tol})`);

test("distributions", () => {
  close(stats.normPpf(0.975), 1.959964, 1e-5);
  close(stats.normPpf(0.5), 0, 1e-12);
  close(stats.tSfTwoSided(2.0, 10), 0.073388, 1e-5);
  close(stats.chi2Sf(3.841459, 1), 0.05, 1e-5);
  close(stats.chi2Sf(5.991465, 2), 0.05, 1e-5);
  close(stats.erfc(1), 0.15729920705028513, 1e-15);
  close(stats.lgamma(10), Math.log(362880), 1e-12);
});

test("z-test matches reference", () => {
  const [z, p] = stats.twoProportionZTest(200, 2000, 250, 2000);
  close(z, 2.50196, 1e-4);
  close(p, 0.012351, 1e-5);
});

test("wilson interval", () => {
  const [lo, hi] = stats.wilsonInterval(50, 100);
  close(lo, 0.4038, 1e-3);
  close(hi, 0.5962, 1e-3);
});

test("sample size matches standard calculators", () => {
  // 5% baseline, +10% relative, 80% power, alpha .05 ≈ 31k per arm
  const n = stats.sampleSizePerVariant(0.05, 0.1);
  assert.ok(n > 30500 && n < 32000, String(n));
  const plan = stats.planTest(0.05, 0.1, 5000, 2);
  assert.equal(plan.days, Math.ceil(plan.total / 5000));
  assert.equal(plan.recommended_days % 7, 0);
});

test("holm adjustment", () => {
  assert.deepEqual(stats.holmAdjust([0.01, 0.04, 0.03]).map((x) => +x.toFixed(12)), [0.03, 0.06, 0.06]);
});

test("SRM detects mismatch", () => {
  assert.equal(stats.srmCheck([5000, 5050], [50, 50]).mismatch, false);
  assert.equal(stats.srmCheck([5000, 5600], [50, 50]).mismatch, true);
});

test("bayes and mSPRT direction", () => {
  const b = stats.bayesianSummary([[1000, 20000], [1200, 20000]]);
  assert.ok(b[1].prob_beat_control > 0.99);
  const seq = stats.msprt(1000, 20000, 1200, 20000, 0.005 ** 2);
  assert.ok(seq.p_value < 0.05);
  assert.ok(seq.ci[0] > 0);
  // Sequential is more conservative than fixed-horizon on the same data
  const [, p] = stats.twoProportionZTest(1000, 20000, 1200, 20000);
  assert.ok(seq.p_value >= p);
});

test("bayesian estimates are calibrated", () => {
  // Identical arms: P(beat control) ≈ 0.5
  const [, b] = stats.bayesianSummary([[100, 1000], [100, 1000]]);
  close(b.prob_beat_control, 0.5, 0.02);
  // Beta sampler mean ≈ a/(a+b)
  const beta = stats.betaSampler(3);
  let s = 0;
  for (let i = 0; i < 20000; i++) s += beta(3, 7);
  close(s / 20000, 0.3, 0.005);
});

test("welch t-test", () => {
  const [t, df, p] = stats.welchTTest(10, 4, 50, 11, 4, 50);
  close(t, 2.5, 1e-9);
  close(df, 98, 1e-6);
  assert.ok(p > 0.01 && p < 0.02);
});

test("thompson weights sum to one with exploration floor", () => {
  const w = stats.thompsonWeights([[10, 1000], [30, 1000], [12, 1000]]);
  close(w.reduce((a, b) => a + b, 0), 1, 1e-9);
  assert.equal(w[1], Math.max(...w));
  assert.ok(Math.min(...w) >= 0.05 - 1e-9);
});
