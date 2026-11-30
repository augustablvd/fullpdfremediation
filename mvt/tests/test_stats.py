import math

from liftlab import stats


def test_distributions():
    assert abs(stats.norm_ppf(0.975) - 1.959964) < 1e-5
    assert abs(stats.norm_ppf(0.5)) < 1e-12
    assert abs(stats.t_sf_two_sided(2.0, 10) - 0.073388) < 1e-5
    assert abs(stats.chi2_sf(3.841459, 1) - 0.05) < 1e-5
    assert abs(stats.chi2_sf(5.991465, 2) - 0.05) < 1e-5


def test_z_test_matches_reference():
    z, p = stats.two_proportion_z_test(200, 2000, 250, 2000)
    assert abs(z - 2.50196) < 1e-4
    assert abs(p - 0.012351) < 1e-5


def test_wilson():
    lo, hi = stats.wilson_interval(50, 100)
    assert abs(lo - 0.4038) < 1e-3 and abs(hi - 0.5962) < 1e-3


def test_sample_size_reference():
    # Evan Miller-style calculators: 5% baseline, +10% relative, 80% power, alpha .05 ≈ 31k per arm
    n = stats.sample_size_per_variant(0.05, 0.10)
    assert 30_500 < n < 32_000
    plan = stats.plan_test(0.05, 0.10, daily_visitors=5000, variations=2)
    assert plan["days"] == math.ceil(plan["total"] / 5000)
    assert plan["recommended_days"] % 7 == 0


def test_holm():
    adj = stats.holm_adjust([0.01, 0.04, 0.03])
    assert adj == [0.03, 0.06, 0.06]


def test_srm_detects_mismatch():
    assert stats.srm_check([5000, 5050], [50, 50])["mismatch"] is False
    assert stats.srm_check([5000, 5600], [50, 50])["mismatch"] is True


def test_bayes_and_msprt_direction():
    b = stats.bayesian_summary([(1000, 20000), (1200, 20000)])
    assert b[1]["prob_beat_control"] > 0.99
    seq = stats.msprt(1000, 20000, 1200, 20000, tau2=(0.005) ** 2)
    assert seq["p_value"] < 0.05
    assert seq["ci"][0] > 0
    # Sequential is more conservative than fixed-horizon on the same data
    _, p = stats.two_proportion_z_test(1000, 20000, 1200, 20000)
    assert seq["p_value"] >= p


def test_welch():
    t, df, p = stats.welch_t_test(10, 4, 50, 11, 4, 50)
    assert abs(t - 2.5) < 1e-9 and abs(df - 98) < 1e-6 and 0.01 < p < 0.02


def test_thompson_weights_sum_to_one():
    w = stats.thompson_weights([(10, 1000), (30, 1000), (12, 1000)])
    assert abs(sum(w) - 1) < 1e-9 and w[1] == max(w) and min(w) >= 0.05 - 1e-9
