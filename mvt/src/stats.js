/**
 * Statistics engine (no dependencies).
 *
 * Implements what the commercial tools ship:
 *  - Fixed-horizon frequentist tests (two-proportion z-test, Welch's t-test for revenue)
 *  - Wilson score intervals and delta-method intervals for relative lift
 *  - Holm-Bonferroni correction for multiple variations / MVT combinations
 *  - Sequential testing via mSPRT (always-valid p-values & CIs, safe to peek)
 *  - Bayesian probability-to-beat-control, probability-to-be-best, expected loss
 *  - Sample-ratio-mismatch (SRM) chi-square check
 *  - Power analysis: sample size, minimum detectable effect, test duration
 */

// --------------------------------------------------------------------------- //
// Special functions
// --------------------------------------------------------------------------- //

/** Complementary error function (Numerical Recipes erfc, |err| < 1.2e-7) refined below. */
function erfcCheb(x) {
  const z = Math.abs(x);
  const t = 2 / (2 + z);
  const ty = 4 * t - 2;
  const cof = [
    -1.3026537197817094, 6.4196979235649026e-1, 1.9476473204185836e-2, -9.561514786808631e-3,
    -9.46595344482036e-4, 3.66839497852761e-4, 4.2523324806907e-5, -2.0278578112534e-5,
    -1.624290004647e-6, 1.30365583558e-6, 1.5626441722e-8, -8.5238095915e-8, 6.529054439e-9,
    5.059343495e-9, -9.91364156e-10, -2.27365122e-10, 9.6467911e-11, 2.394038e-12,
    -6.886027e-12, 8.94487e-13, 3.13092e-13, -1.12708e-13, 3.81e-16, 7.106e-15,
    -1.523e-15, -9.4e-17, 1.21e-16, -2.8e-17,
  ];
  let d = 0;
  let dd = 0;
  for (let j = cof.length - 1; j > 0; j--) {
    const tmp = d;
    d = ty * d - dd + cof[j];
    dd = tmp;
  }
  const res = t * Math.exp(-z * z + 0.5 * (cof[0] + ty * d) - dd);
  return x >= 0 ? res : 2 - res;
}

export const erfc = erfcCheb; // Chebyshev fit, relative accuracy ~1e-16
export const erf = (x) => 1 - erfcCheb(x);

export const normCdf = (x) => 0.5 * erfc(-x / Math.SQRT2);
export const normSf = (x) => 0.5 * erfc(x / Math.SQRT2);

/** Inverse standard normal CDF (Acklam's algorithm + one Halley refinement step). */
export function normPpf(p) {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    throw new RangeError("p must be in (0, 1)");
  }
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const plow = 0.02425;
  const phigh = 1 - plow;
  let x;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p > phigh) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const e = normCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/** log Gamma (Lanczos, g=7, n=9). */
export function lgamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  const g = 7;
  const coef = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7];
  x -= 1;
  let a = coef[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += coef[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function betacf(a, b, x) {
  const maxIter = 300;
  const eps = 3e-14;
  const fpmin = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  d = 1 / (Math.abs(d) > fpmin ? d : fpmin);
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    d = 1 / (Math.abs(d) > fpmin ? d : fpmin);
    c = 1 + aa / c;
    c = Math.abs(c) > fpmin ? c : fpmin;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    d = 1 / (Math.abs(d) > fpmin ? d : fpmin);
    c = 1 + aa / c;
    c = Math.abs(c) > fpmin ? c : fpmin;
    const de = d * c;
    h *= de;
    if (Math.abs(de - 1) < eps) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function betainc(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lnBt = lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log1p(-x);
  const bt = Math.exp(lnBt);
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export function tSfTwoSided(t, df) {
  if (df <= 0 || Number.isNaN(t)) return 1;
  if (df > 1e6) return 2 * normSf(Math.abs(t));
  return betainc(df / 2, 0.5, df / (df + t * t));
}

/** Regularized upper incomplete gamma Q(a, x). */
export function gammaincc(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let ap = a;
    let s = 1 / a;
    let delta = 1 / a;
    for (let i = 0; i < 1000; i++) {
      ap += 1;
      delta *= x / ap;
      s += delta;
      if (Math.abs(delta) < Math.abs(s) * 1e-15) break;
    }
    return 1 - s * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  let b = x + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    d = 1 / (Math.abs(d) > 1e-300 ? d : 1e-300);
    c = b + an / c;
    c = Math.abs(c) > 1e-300 ? c : 1e-300;
    const de = d * c;
    h *= de;
    if (Math.abs(de - 1) < 1e-15) break;
  }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}

export const chi2Sf = (x, k) => gammaincc(k / 2, x / 2);

// --------------------------------------------------------------------------- //
// Intervals & tests
// --------------------------------------------------------------------------- //

export function wilsonInterval(conv, n, confidence = 0.95) {
  if (n <= 0) return [0, 0];
  const z = normPpf(1 - (1 - confidence) / 2);
  const p = conv / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Pooled two-sided z-test. Returns [z, pValue]. */
export function twoProportionZTest(cA, nA, cB, nB) {
  if (nA <= 0 || nB <= 0) return [0, 1];
  const pool = (cA + cB) / (nA + nB);
  const se = Math.sqrt(pool * (1 - pool) * (1 / nA + 1 / nB));
  if (se === 0) return [0, 1];
  const z = (cB / nB - cA / nA) / se;
  return [z, 2 * normSf(Math.abs(z))];
}

/** Unpooled CI on the absolute difference in rates (B - A). */
export function diffInterval(cA, nA, cB, nB, confidence = 0.95) {
  if (nA <= 0 || nB <= 0) return [0, 0];
  const pa = cA / nA;
  const pb = cB / nB;
  const se = Math.sqrt((pa * (1 - pa)) / nA + (pb * (1 - pb)) / nB);
  const z = normPpf(1 - (1 - confidence) / 2);
  const d = pb - pa;
  return [d - z * se, d + z * se];
}

/** Delta-method CI on the log rate ratio, mapped back to relative lift. */
export function relativeLiftInterval(cA, nA, cB, nB, confidence = 0.95) {
  if (Math.min(cA, cB) <= 0 || nA <= 0 || nB <= 0) return [null, null];
  const pa = cA / nA;
  const pb = cB / nB;
  const se = Math.sqrt((1 - pa) / (nA * pa) + (1 - pb) / (nB * pb));
  const z = normPpf(1 - (1 - confidence) / 2);
  const lr = Math.log(pb / pa);
  return [Math.exp(lr - z * se) - 1, Math.exp(lr + z * se) - 1];
}

/** Welch's unequal-variance t-test. Returns [t, df, twoSidedP]. */
export function welchTTest(meanA, varA, nA, meanB, varB, nB) {
  if (nA < 2 || nB < 2) return [0, 0, 1];
  const va = varA / nA;
  const vb = varB / nB;
  const se2 = va + vb;
  if (se2 <= 0) return [0, 0, 1];
  const t = (meanB - meanA) / Math.sqrt(se2);
  const df = va || vb ? (se2 * se2) / ((va * va) / (nA - 1) + (vb * vb) / (nB - 1)) : 0;
  return [t, df, tSfTwoSided(t, df)];
}

export function meanVarFromSums(total, sumsq, n) {
  if (n <= 0) return [0, 0];
  const mean = total / n;
  const variance = n > 1 ? Math.max(0, (sumsq - n * mean * mean) / (n - 1)) : 0;
  return [mean, variance];
}

/** Holm-Bonferroni step-down adjusted p-values (controls family-wise error). */
export function holmAdjust(pvalues) {
  const m = pvalues.length;
  const order = [...pvalues.keys()].sort((i, j) => pvalues[i] - pvalues[j]);
  const adjusted = new Array(m).fill(1);
  let running = 0;
  order.forEach((i, rank) => {
    running = Math.max(running, Math.min(1, (m - rank) * pvalues[i]));
    adjusted[i] = running;
  });
  return adjusted;
}

// --------------------------------------------------------------------------- //
// Sequential testing (mSPRT — Johari, Pekelis & Walsh 2017)
// --------------------------------------------------------------------------- //

/** Always-valid p-value and CI for the difference in conversion rates (safe to peek). */
export function msprt(cA, nA, cB, nB, tau2, confidence = 0.95) {
  if (nA <= 1 || nB <= 1) return { p_value: 1, ci: [null, null] };
  const pa = cA / nA;
  const pb = cB / nB;
  const v = pa * (1 - pa) + pb * (1 - pb);
  if (v <= 0 || tau2 <= 0) return { p_value: 1, ci: [null, null] };
  const n = 2 / (1 / nA + 1 / nB); // harmonic mean of arm sizes
  const theta = pb - pa;
  const denom = v + n * tau2;
  const logLambda = 0.5 * Math.log(v / denom) + (n * n * tau2 * theta * theta) / (2 * v * denom);
  const p = logLambda <= 0 ? 1 : Math.min(1, Math.exp(-logLambda));
  const alpha = 1 - confidence;
  const half = Math.sqrt(((2 * v * denom) / (n * n * tau2)) * (Math.log(1 / alpha) + 0.5 * Math.log(denom / v)));
  return { p_value: p, ci: [theta - half, theta + half] };
}

// --------------------------------------------------------------------------- //
// Bayesian (Beta-Binomial, uniform prior)
// --------------------------------------------------------------------------- //

/** Seeded PRNG (mulberry32) so results are stable between refreshes. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSampler(rand) {
  let spare = null;
  return () => {
    if (spare !== null) {
      const s = spare;
      spare = null;
      return s;
    }
    let u = 0;
    while (u === 0) u = rand();
    const v = rand();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}

/** Gamma(shape, 1) via Marsaglia-Tsang. */
function gammaSample(shape, rand, normal) {
  if (shape < 1) return gammaSample(shape + 1, rand, normal) * Math.pow(rand() || 1e-300, 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x;
    let v;
    do {
      x = normal();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

export function betaSampler(seed) {
  const rand = rng(seed);
  const normal = normalSampler(rand);
  return (a, b) => {
    const x = gammaSample(a, rand, normal);
    const y = gammaSample(b, rand, normal);
    return x / (x + y);
  };
}

/** P(beat control), P(best) and expected loss for each arm via Monte Carlo. arms = [[conv, n], ...] */
export function bayesianSummary(arms, controlIndex = 0, draws = 20000, seed = 7) {
  const k = arms.length;
  if (k === 0) return [];
  const beta = betaSampler(seed);
  const params = arms.map(([c, n]) => [1 + c, 1 + Math.max(n - c, 0)]);
  const winsCtrl = new Array(k).fill(0);
  const winsBest = new Array(k).fill(0);
  const loss = new Array(k).fill(0);
  const s = new Array(k);
  for (let d = 0; d < draws; d++) {
    let mx = -1;
    let bi = 0;
    for (let i = 0; i < k; i++) {
      s[i] = beta(params[i][0], params[i][1]);
      if (s[i] > mx) {
        mx = s[i];
        bi = i;
      }
    }
    winsBest[bi]++;
    for (let i = 0; i < k; i++) {
      if (s[i] > s[controlIndex]) winsCtrl[i]++;
      loss[i] += mx - s[i];
    }
  }
  return arms.map((_, i) => ({
    prob_beat_control: i === controlIndex ? null : winsCtrl[i] / draws,
    prob_best: winsBest[i] / draws,
    expected_loss: loss[i] / draws,
  }));
}

/** Multi-armed bandit allocation: P(best) per arm with an exploration floor. */
export function thompsonWeights(arms, draws = 5000, seed = 11, floor = 0.05) {
  const probs = bayesianSummary(arms, 0, draws, seed).map((b) => b.prob_best);
  const k = probs.length;
  if (k === 0) return [];
  const f = Math.min(floor, 1 / k);
  const weights = probs.map((p) => f + (1 - f * k) * p);
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

// --------------------------------------------------------------------------- //
// Data quality
// --------------------------------------------------------------------------- //

/** Sample Ratio Mismatch: chi-square goodness-of-fit of visitor split vs. configured weights. */
export function srmCheck(observed, expectedWeights, threshold = 0.001) {
  const total = observed.reduce((a, b) => a + b, 0);
  const wsum = expectedWeights.reduce((a, b) => a + b, 0);
  if (total === 0 || wsum <= 0 || observed.length < 2) return { chi2: 0, p_value: 1, mismatch: false };
  let chi2 = 0;
  observed.forEach((o, i) => {
    const e = (total * expectedWeights[i]) / wsum;
    if (e > 0) chi2 += ((o - e) * (o - e)) / e;
  });
  const p = chi2Sf(chi2, observed.length - 1);
  return { chi2, p_value: p, mismatch: p < threshold };
}

// --------------------------------------------------------------------------- //
// Power analysis / planning
// --------------------------------------------------------------------------- //

/** Visitors per variation for a two-sided two-proportion test (Bonferroni across comparisons). */
export function sampleSizePerVariant(baseline, mdeRelative, confidence = 0.95, power = 0.8, comparisons = 1) {
  const p1 = baseline;
  const p2 = baseline * (1 + mdeRelative);
  if (!(p1 > 0 && p1 < 1) || !(p2 > 0 && p2 < 1) || p1 === p2) return null;
  const alpha = (1 - confidence) / Math.max(1, comparisons);
  const za = normPpf(1 - alpha / 2);
  const zb = normPpf(power);
  const pbar = (p1 + p2) / 2;
  const num = (za * Math.sqrt(2 * pbar * (1 - pbar)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2;
  return Math.ceil(num / (p2 - p1) ** 2);
}

/** Smallest relative lift detectable with the given sample (approximation). */
export function minimumDetectableEffect(baseline, nPerVariant, confidence = 0.95, power = 0.8, comparisons = 1) {
  if (nPerVariant <= 0 || !(baseline > 0 && baseline < 1)) return null;
  const alpha = (1 - confidence) / Math.max(1, comparisons);
  const z = normPpf(1 - alpha / 2) + normPpf(power);
  return (z * Math.sqrt((2 * baseline * (1 - baseline)) / nPerVariant)) / baseline;
}

export function achievedPower(p1, p2, n1, n2, confidence = 0.95) {
  if (n1 <= 0 || n2 <= 0 || !(p1 > 0 && p1 < 1)) return null;
  const se = Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2);
  if (se === 0) return null;
  const za = normPpf(1 - (1 - confidence) / 2);
  const d = Math.abs(p2 - p1) / se;
  return normCdf(d - za) + normCdf(-d - za);
}

/** Full pre-test plan: per-variant sample, total sample and duration. */
export function planTest(baseline, mdeRelative, dailyVisitors, variations, trafficPercent = 100,
  confidence = 0.95, power = 0.8, correction = true) {
  const comparisons = correction ? Math.max(1, variations - 1) : 1;
  const n = sampleSizePerVariant(baseline, mdeRelative, confidence, power, comparisons);
  if (n === null) return { per_variant: null, total: null, days: null };
  const total = n * variations;
  const eligibleDaily = (dailyVisitors * trafficPercent) / 100;
  const days = eligibleDaily > 0 ? Math.ceil(total / eligibleDaily) : null;
  return {
    per_variant: n,
    total,
    days,
    // Best practice: always run whole weeks to cover weekly seasonality.
    recommended_days: days ? Math.max(7, Math.ceil(days / 7) * 7) : null,
    comparisons,
  };
}
