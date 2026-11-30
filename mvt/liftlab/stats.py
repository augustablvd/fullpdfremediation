"""Statistics engine (pure Python, no SciPy dependency).

Implements what the commercial tools ship:
  * Fixed-horizon frequentist tests (two-proportion z-test, Welch's t-test for revenue)
  * Wilson score intervals and delta-method intervals for relative lift
  * Holm-Bonferroni correction for multiple variations / MVT combinations
  * Sequential testing via mSPRT (always-valid p-values & CIs, safe to peek)
  * Bayesian probability-to-beat-control, probability-to-be-best, expected loss
  * Sample-ratio-mismatch (SRM) chi-square check
  * Power analysis: sample size, minimum detectable effect, test duration
"""
from __future__ import annotations

import math
import random

# --------------------------------------------------------------------------- #
# Distributions
# --------------------------------------------------------------------------- #

def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def norm_sf(x: float) -> float:
    return 0.5 * math.erfc(x / math.sqrt(2.0))


def norm_ppf(p: float) -> float:
    """Inverse standard normal CDF (Acklam's algorithm, |rel err| < 1.2e-9 after refinement)."""
    if not 0.0 < p < 1.0:
        if p == 0.0:
            return -math.inf
        if p == 1.0:
            return math.inf
        raise ValueError("p must be in (0, 1)")
    a = [-3.969683028665376e01, 2.209460984245205e02, -2.759285104469687e02,
         1.383577518672690e02, -3.066479806614716e01, 2.506628277459239e00]
    b = [-5.447609879822406e01, 1.615858368580409e02, -1.556989798598866e02,
         6.680131188771972e01, -1.328068155288572e01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e00,
         -2.549732539343734e00, 4.374664141464968e00, 2.938163982698783e00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e00, 3.754408661907416e00]
    plow, phigh = 0.02425, 1 - 0.02425
    if p < plow:
        q = math.sqrt(-2 * math.log(p))
        x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / \
            ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    elif p > phigh:
        q = math.sqrt(-2 * math.log(1 - p))
        x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / \
            ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    else:
        q = p - 0.5
        r = q * q
        x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / \
            (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    # One step of Halley refinement
    e = norm_cdf(x) - p
    u = e * math.sqrt(2 * math.pi) * math.exp(x * x / 2)
    return x - u / (1 + x * u / 2)


def _betacf(a: float, b: float, x: float) -> float:
    max_iter, eps, fpmin = 300, 3e-14, 1e-300
    qab, qap, qam = a + b, a + 1, a - 1
    c, d = 1.0, 1 - qab * x / qap
    d = 1 / (d if abs(d) > fpmin else fpmin)
    h = d
    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > fpmin else fpmin)
        c = 1 + aa / c
        c = c if abs(c) > fpmin else fpmin
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > fpmin else fpmin)
        c = 1 + aa / c
        c = c if abs(c) > fpmin else fpmin
        de = d * c
        h *= de
        if abs(de - 1) < eps:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    """Regularized incomplete beta I_x(a, b)."""
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    ln_bt = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x)
    bt = math.exp(ln_bt)
    if x < (a + 1) / (a + b + 2):
        return bt * _betacf(a, b, x) / a
    return 1 - bt * _betacf(b, a, 1 - x) / b


def t_sf_two_sided(t: float, df: float) -> float:
    if df <= 0 or math.isnan(t):
        return 1.0
    if df > 1e6:
        return 2 * norm_sf(abs(t))
    return betainc(df / 2, 0.5, df / (df + t * t))


def gammaincc(a: float, x: float) -> float:
    """Regularized upper incomplete gamma Q(a, x)."""
    if x <= 0:
        return 1.0
    if x < a + 1:  # series for P, return 1-P
        ap, s, delta = a, 1.0 / a, 1.0 / a
        for _ in range(1000):
            ap += 1
            delta *= x / ap
            s += delta
            if abs(delta) < abs(s) * 1e-15:
                break
        return 1 - s * math.exp(-x + a * math.log(x) - math.lgamma(a))
    b, c, d = x + 1 - a, 1e300, 1 / (x + 1 - a)
    h = d
    for i in range(1, 1000):
        an = -i * (i - a)
        b += 2
        d = an * d + b
        d = 1 / (d if abs(d) > 1e-300 else 1e-300)
        c = b + an / c
        c = c if abs(c) > 1e-300 else 1e-300
        de = d * c
        h *= de
        if abs(de - 1) < 1e-15:
            break
    return math.exp(-x + a * math.log(x) - math.lgamma(a)) * h


def chi2_sf(x: float, k: int) -> float:
    return gammaincc(k / 2.0, x / 2.0)


# --------------------------------------------------------------------------- #
# Intervals & tests
# --------------------------------------------------------------------------- #

def wilson_interval(conv: int, n: int, confidence: float = 0.95) -> tuple[float, float]:
    if n <= 0:
        return (0.0, 0.0)
    z = norm_ppf(1 - (1 - confidence) / 2)
    p = conv / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def two_proportion_z_test(c_a: int, n_a: int, c_b: int, n_b: int) -> tuple[float, float]:
    """Pooled two-sided z-test. Returns (z, p_value)."""
    if n_a <= 0 or n_b <= 0:
        return (0.0, 1.0)
    p_pool = (c_a + c_b) / (n_a + n_b)
    se = math.sqrt(p_pool * (1 - p_pool) * (1 / n_a + 1 / n_b))
    if se == 0:
        return (0.0, 1.0)
    z = (c_b / n_b - c_a / n_a) / se
    return (z, 2 * norm_sf(abs(z)))


def diff_interval(c_a: int, n_a: int, c_b: int, n_b: int, confidence: float = 0.95) -> tuple[float, float]:
    """Unpooled CI on the absolute difference in rates (B - A)."""
    if n_a <= 0 or n_b <= 0:
        return (0.0, 0.0)
    pa, pb = c_a / n_a, c_b / n_b
    se = math.sqrt(pa * (1 - pa) / n_a + pb * (1 - pb) / n_b)
    z = norm_ppf(1 - (1 - confidence) / 2)
    d = pb - pa
    return (d - z * se, d + z * se)


def relative_lift_interval(c_a: int, n_a: int, c_b: int, n_b: int,
                           confidence: float = 0.95) -> tuple[float | None, float | None]:
    """Delta-method CI on the log rate ratio, mapped back to relative lift."""
    if min(c_a, c_b) <= 0 or n_a <= 0 or n_b <= 0:
        return (None, None)
    pa, pb = c_a / n_a, c_b / n_b
    se = math.sqrt((1 - pa) / (n_a * pa) + (1 - pb) / (n_b * pb))
    z = norm_ppf(1 - (1 - confidence) / 2)
    lr = math.log(pb / pa)
    return (math.exp(lr - z * se) - 1, math.exp(lr + z * se) - 1)


def welch_t_test(mean_a: float, var_a: float, n_a: int,
                 mean_b: float, var_b: float, n_b: int) -> tuple[float, float, float]:
    """Welch's unequal-variance t-test. Returns (t, df, two-sided p)."""
    if n_a < 2 or n_b < 2:
        return (0.0, 0.0, 1.0)
    va, vb = var_a / n_a, var_b / n_b
    se2 = va + vb
    if se2 <= 0:
        return (0.0, 0.0, 1.0)
    t = (mean_b - mean_a) / math.sqrt(se2)
    df = se2 ** 2 / ((va ** 2) / (n_a - 1) + (vb ** 2) / (n_b - 1)) if (va or vb) else 0.0
    return (t, df, t_sf_two_sided(t, df))


def mean_var_from_sums(total: float, sumsq: float, n: int) -> tuple[float, float]:
    if n <= 0:
        return (0.0, 0.0)
    mean = total / n
    var = max(0.0, (sumsq - n * mean * mean) / (n - 1)) if n > 1 else 0.0
    return (mean, var)


def holm_adjust(pvalues: list[float]) -> list[float]:
    """Holm-Bonferroni step-down adjusted p-values (controls family-wise error)."""
    m = len(pvalues)
    order = sorted(range(m), key=lambda i: pvalues[i])
    adjusted = [1.0] * m
    running = 0.0
    for rank, i in enumerate(order):
        val = min(1.0, (m - rank) * pvalues[i])
        running = max(running, val)
        adjusted[i] = running
    return adjusted


# --------------------------------------------------------------------------- #
# Sequential testing (mSPRT — Johari, Pekelis & Walsh 2017)
# --------------------------------------------------------------------------- #

def msprt(c_a: int, n_a: int, c_b: int, n_b: int, tau2: float,
          confidence: float = 0.95) -> dict:
    """Always-valid p-value and CI for the difference in conversion rates.

    Valid no matter how often results are checked (no peeking penalty).
    """
    if n_a <= 1 or n_b <= 1:
        return {"p_value": 1.0, "ci": (None, None)}
    pa, pb = c_a / n_a, c_b / n_b
    v = pa * (1 - pa) + pb * (1 - pb)
    if v <= 0 or tau2 <= 0:
        return {"p_value": 1.0, "ci": (None, None)}
    n = 2.0 / (1.0 / n_a + 1.0 / n_b)  # harmonic mean of arm sizes
    theta = pb - pa
    denom = v + n * tau2
    log_lambda = 0.5 * math.log(v / denom) + (n * n * tau2 * theta * theta) / (2 * v * denom)
    p = 1.0 if log_lambda <= 0 else min(1.0, math.exp(-log_lambda))
    alpha = 1 - confidence
    half = math.sqrt(2 * v * denom / (n * n * tau2) * (math.log(1 / alpha) + 0.5 * math.log(denom / v)))
    return {"p_value": p, "ci": (theta - half, theta + half)}


# --------------------------------------------------------------------------- #
# Bayesian (Beta-Binomial, uniform prior)
# --------------------------------------------------------------------------- #

def bayesian_summary(arms: list[tuple[int, int]], control_index: int = 0,
                     draws: int = 20000, seed: int = 7) -> list[dict]:
    """P(beat control), P(best) and expected loss for each arm via Monte Carlo."""
    k = len(arms)
    if k == 0:
        return []
    try:
        import numpy as np  # optional speed-up
        rng = np.random.default_rng(seed)
        samples = np.column_stack([
            rng.beta(1 + c, 1 + max(n - c, 0), size=draws) for c, n in arms])
        best = samples.argmax(axis=1)
        mx = samples.max(axis=1)
        ctrl = samples[:, control_index]
        out = []
        for i in range(k):
            out.append({
                "prob_beat_control": None if i == control_index else float((samples[:, i] > ctrl).mean()),
                "prob_best": float((best == i).mean()),
                "expected_loss": float((mx - samples[:, i]).mean()),
            })
        return out
    except ImportError:
        pass
    rng = random.Random(seed)
    wins_ctrl, wins_best, loss = [0] * k, [0] * k, [0.0] * k
    params = [(1 + c, 1 + max(n - c, 0)) for c, n in arms]
    for _ in range(draws):
        s = [rng.betavariate(a, b) for a, b in params]
        mx = max(s)
        bi = s.index(mx)
        wins_best[bi] += 1
        for i in range(k):
            if s[i] > s[control_index]:
                wins_ctrl[i] += 1
            loss[i] += mx - s[i]
    return [{
        "prob_beat_control": None if i == control_index else wins_ctrl[i] / draws,
        "prob_best": wins_best[i] / draws,
        "expected_loss": loss[i] / draws,
    } for i in range(k)]


def thompson_weights(arms: list[tuple[int, int]], draws: int = 5000, seed: int | None = None,
                     floor: float = 0.05) -> list[float]:
    """Multi-armed bandit allocation: P(best) per arm with an exploration floor."""
    probs = [b["prob_best"] for b in bayesian_summary(arms, 0, draws, seed if seed is not None else 11)]
    k = len(probs)
    if k == 0:
        return []
    floor = min(floor, 1.0 / k)
    weights = [floor + (1 - floor * k) * p for p in probs]
    total = sum(weights)
    return [w / total for w in weights]


# --------------------------------------------------------------------------- #
# Data quality
# --------------------------------------------------------------------------- #

def srm_check(observed: list[int], expected_weights: list[float], threshold: float = 0.001) -> dict:
    """Sample Ratio Mismatch: chi-square goodness-of-fit of visitor split vs. configured weights."""
    total = sum(observed)
    wsum = sum(expected_weights)
    if total == 0 or wsum <= 0 or len(observed) < 2:
        return {"chi2": 0.0, "p_value": 1.0, "mismatch": False}
    chi2 = 0.0
    for o, w in zip(observed, expected_weights):
        e = total * w / wsum
        if e > 0:
            chi2 += (o - e) ** 2 / e
    p = chi2_sf(chi2, len(observed) - 1)
    return {"chi2": chi2, "p_value": p, "mismatch": p < threshold}


# --------------------------------------------------------------------------- #
# Power analysis / planning
# --------------------------------------------------------------------------- #

def sample_size_per_variant(baseline: float, mde_relative: float, confidence: float = 0.95,
                            power: float = 0.8, comparisons: int = 1) -> int | None:
    """Visitors per variation for a two-sided two-proportion test (Bonferroni across comparisons)."""
    p1 = baseline
    p2 = baseline * (1 + mde_relative)
    if not (0 < p1 < 1) or not (0 < p2 < 1) or p1 == p2:
        return None
    alpha = (1 - confidence) / max(1, comparisons)
    za = norm_ppf(1 - alpha / 2)
    zb = norm_ppf(power)
    pbar = (p1 + p2) / 2
    num = (za * math.sqrt(2 * pbar * (1 - pbar)) + zb * math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2
    return int(math.ceil(num / (p2 - p1) ** 2))


def minimum_detectable_effect(baseline: float, n_per_variant: int, confidence: float = 0.95,
                              power: float = 0.8, comparisons: int = 1) -> float | None:
    """Smallest relative lift detectable with the given sample (approximation)."""
    if n_per_variant <= 0 or not (0 < baseline < 1):
        return None
    alpha = (1 - confidence) / max(1, comparisons)
    z = norm_ppf(1 - alpha / 2) + norm_ppf(power)
    return z * math.sqrt(2 * baseline * (1 - baseline) / n_per_variant) / baseline


def achieved_power(p1: float, p2: float, n1: int, n2: int, confidence: float = 0.95) -> float | None:
    if n1 <= 0 or n2 <= 0 or not (0 < p1 < 1):
        return None
    se = math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)
    if se == 0:
        return None
    za = norm_ppf(1 - (1 - confidence) / 2)
    d = abs(p2 - p1) / se
    return norm_cdf(d - za) + norm_cdf(-d - za)


def plan_test(baseline: float, mde_relative: float, daily_visitors: float, variations: int,
              traffic_percent: float = 100.0, confidence: float = 0.95, power: float = 0.8,
              correction: bool = True) -> dict:
    """Full pre-test plan: per-variant sample, total sample and duration."""
    comparisons = max(1, variations - 1) if correction else 1
    n = sample_size_per_variant(baseline, mde_relative, confidence, power, comparisons)
    if n is None:
        return {"per_variant": None, "total": None, "days": None}
    total = n * variations
    eligible_daily = daily_visitors * traffic_percent / 100.0
    days = math.ceil(total / eligible_daily) if eligible_daily > 0 else None
    return {
        "per_variant": n,
        "total": total,
        "days": days,
        # Best practice: always run whole weeks to cover weekly seasonality.
        "recommended_days": max(7, int(math.ceil(days / 7.0) * 7)) if days else None,
        "comparisons": comparisons,
    }
