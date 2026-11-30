"""Turns raw assignments/conversions into a decision-ready results report."""
from __future__ import annotations

import math
from collections import Counter, defaultdict
from datetime import datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from . import stats
from .models import Assignment, Conversion, Event, Experiment, Goal, Variation, utcnow

DEFAULT_SETTINGS = {
    "confidence": 0.95,          # significance threshold (1 - alpha)
    "power": 0.80,
    "mde": 0.10,                 # relative minimum detectable effect for planning
    "min_runtime_days": 7,       # full business cycle before calling a test
    "min_conversions": 25,       # per arm before any call is made
    "stats_engine": "sequential",  # sequential | frequentist | bayesian
    "correction": "holm",        # holm | none
    "daily_visitors": None,      # optional estimate for pre-launch planning
}


def experiment_settings(exp: Experiment) -> dict:
    merged = dict(DEFAULT_SETTINGS)
    merged.update({k: v for k, v in (exp.settings or {}).items() if v is not None})
    return merged


def _runtime_days(exp: Experiment) -> float:
    if not exp.started_at:
        return 0.0
    end = exp.ended_at or utcnow()
    return max(0.0, (end - exp.started_at).total_seconds() / 86400)


def _safe(x):
    if x is None:
        return None
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    return x


def analyze(db: Session, exp: Experiment, include_series: bool = True) -> dict:
    cfg = experiment_settings(exp)
    conf = float(cfg["confidence"])
    variations: list[Variation] = list(exp.variations)
    goals: list[Goal] = list(exp.goals)
    if not variations:
        return {"experiment_id": exp.id, "variations": [], "goals": [], "recommendation": None}
    control = next((v for v in variations if v.is_control), variations[0])
    ordered = [control] + [v for v in variations if v.id != control.id]
    idx = {v.id: i for i, v in enumerate(ordered)}

    visitors = dict(
        db.query(Assignment.variation_id, func.count(Assignment.id))
        .filter(Assignment.experiment_id == exp.id).group_by(Assignment.variation_id).all())
    conv_rows = (
        db.query(Conversion.goal_id, Conversion.variation_id, func.count(Conversion.id),
                 func.sum(Conversion.count), func.sum(Conversion.revenue),
                 func.sum(Conversion.revenue * Conversion.revenue))
        .filter(Conversion.experiment_id == exp.id)
        .group_by(Conversion.goal_id, Conversion.variation_id).all())
    conv = defaultdict(dict)
    for goal_id, var_id, uniq, total, rev, revsq in conv_rows:
        conv[goal_id][var_id] = {"unique": int(uniq or 0), "total": int(total or 0),
                                 "revenue": float(rev or 0), "revsq": float(revsq or 0)}

    primary = next((g for g in goals if g.id == exp.primary_goal_id), None) or \
        next((g for g in goals if g.is_primary), None) or (goals[0] if goals else None)

    weights = [max(v.weight, 0) for v in ordered]
    srm = stats.srm_check([visitors.get(v.id, 0) for v in ordered], weights) \
        if exp.allocation != "bandit" else {"chi2": 0, "p_value": 1.0, "mismatch": False, "skipped": "bandit"}

    goal_reports = [_goal_report(g, ordered, idx, visitors, conv.get(g.id, {}), cfg, exp) for g in goals]
    primary_report = next((r for r in goal_reports if primary and r["goal_id"] == primary.id), None)

    report = {
        "experiment_id": exp.id,
        "status": exp.status,
        "type": exp.type,
        "generated_at": utcnow().isoformat() + "Z",
        "runtime_days": round(_runtime_days(exp), 2),
        "settings": cfg,
        "total_visitors": sum(visitors.values()),
        "variations": [{"id": v.id, "key": v.key, "name": v.name, "is_control": v.id == control.id,
                        "visitors": visitors.get(v.id, 0), "weight": v.weight} for v in ordered],
        "primary_goal_id": primary.id if primary else None,
        "goals": goal_reports,
        "srm": srm,
        "power": _power_report(primary_report, ordered, visitors, cfg, exp),
    }
    report["recommendation"] = _recommend(report, primary_report, cfg, exp)
    if exp.type == "mvt" and exp.factors and primary:
        report["mvt"] = _main_effects(exp, ordered, visitors, conv.get(primary.id, {}), conf)
    if include_series and primary:
        report["timeseries"] = _timeseries(db, exp, ordered, primary.id)
        report["segments"] = _segments(db, exp, ordered, primary.id, conf)
    return report


def _goal_report(goal: Goal, ordered, idx, visitors, gconv, cfg, exp) -> dict:
    conf = float(cfg["confidence"])
    control = ordered[0]
    n_c = visitors.get(control.id, 0)
    c_c = gconv.get(control.id, {}).get("unique", 0)
    rate_c = c_c / n_c if n_c else 0.0
    # mSPRT mixing variance: centred on the effect size we plan to detect.
    tau = max(rate_c, 0.01) * float(cfg["mde"])
    tau2 = max(tau * tau, 1e-6)

    arms = []
    for v in ordered:
        n = visitors.get(v.id, 0)
        g = gconv.get(v.id, {"unique": 0, "total": 0, "revenue": 0.0, "revsq": 0.0})
        arms.append((v, n, g))

    bayes = stats.bayesian_summary([(g["unique"], n) for _, n, g in arms], 0)
    rows, pvals = [], []
    for i, (v, n, g) in enumerate(arms):
        c = g["unique"]
        rate = c / n if n else 0.0
        lo, hi = stats.wilson_interval(c, n, conf)
        row = {
            "variation_id": v.id, "key": v.key, "name": v.name, "is_control": i == 0,
            "visitors": n, "conversions": c, "total_events": g["total"],
            "rate": rate, "rate_ci": [lo, hi],
            "prob_best": bayes[i]["prob_best"], "expected_loss": bayes[i]["expected_loss"],
        }
        if goal.type == "revenue" or g["revenue"]:
            mean, var = stats.mean_var_from_sums(g["revenue"], g["revsq"], n)
            row["revenue"] = {"total": g["revenue"], "per_visitor": mean,
                              "per_conversion": g["revenue"] / c if c else 0.0, "variance": var}
        if i > 0:
            z, p = stats.two_proportion_z_test(c_c, n_c, c, n)
            dlo, dhi = stats.diff_interval(c_c, n_c, c, n, conf)
            llo, lhi = stats.relative_lift_interval(c_c, n_c, c, n, conf)
            seq = stats.msprt(c_c, n_c, c, n, tau2, conf)
            row.update({
                "lift": (rate / rate_c - 1) if rate_c else None,
                "lift_ci": [llo, lhi],
                "abs_diff": rate - rate_c, "abs_diff_ci": [dlo, dhi],
                "z": z, "p_value": p,
                "seq_p_value": seq["p_value"], "seq_ci": list(seq["ci"]),
                "prob_beat_control": bayes[i]["prob_beat_control"],
            })
            if "revenue" in row and "revenue" in rows[0]:
                rc = rows[0]["revenue"]
                t, df, rp = stats.welch_t_test(rc["per_visitor"], rc["variance"], n_c,
                                               row["revenue"]["per_visitor"], row["revenue"]["variance"], n)
                row["revenue"].update({
                    "lift": (row["revenue"]["per_visitor"] / rc["per_visitor"] - 1) if rc["per_visitor"] else None,
                    "t": t, "df": df, "p_value": rp})
            pvals.append(p)
        rows.append(row)

    adjusted = stats.holm_adjust(pvals) if cfg["correction"] == "holm" and len(pvals) > 1 else pvals
    alpha = 1 - conf
    engine = cfg["stats_engine"]
    for row, adj in zip(rows[1:], adjusted):
        row["p_adjusted"] = adj
        if engine == "bayesian":
            pb = row["prob_beat_control"] or 0
            sig = pb >= conf or pb <= 1 - conf
        elif engine == "frequentist":
            sig = adj < alpha
        else:  # sequential — Bonferroni on always-valid p-values
            m = len(pvals) if cfg["correction"] == "holm" else 1
            sig = min(1.0, row["seq_p_value"] * m) < alpha
        row["significant"] = bool(sig)
        row["direction"] = "up" if row["abs_diff"] > 0 else ("down" if row["abs_diff"] < 0 else "flat")
        row["confidence"] = 1 - (row["seq_p_value"] if engine == "sequential" else adj) \
            if engine != "bayesian" else max(row["prob_beat_control"] or 0, 1 - (row["prob_beat_control"] or 0))
    for row in rows:
        for k, val in list(row.items()):
            if isinstance(val, float):
                row[k] = _safe(val)
    return {"goal_id": goal.id, "name": goal.name, "type": goal.type, "is_primary": goal.is_primary,
            "engine": engine, "variations": rows}


def _power_report(primary_report, ordered, visitors, cfg, exp) -> dict:
    conf, power, mde = float(cfg["confidence"]), float(cfg["power"]), float(cfg["mde"])
    k = len(ordered)
    comparisons = max(1, k - 1) if cfg["correction"] == "holm" else 1
    out = {"comparisons": comparisons, "mde": mde}
    baseline = None
    if primary_report:
        ctrl = primary_report["variations"][0]
        baseline = ctrl["rate"] if ctrl["visitors"] >= 100 and ctrl["conversions"] > 0 else None
    out["baseline_rate"] = baseline
    if not baseline:
        out["note"] = "Need at least 100 control visitors with a conversion to estimate the baseline."
        return out
    required = stats.sample_size_per_variant(baseline, mde, conf, power, comparisons)
    current_min = min(visitors.get(v.id, 0) for v in ordered)
    days = _runtime_days(exp)
    total = sum(visitors.get(v.id, 0) for v in ordered)
    daily = total / days if days >= 0.5 else None
    out.update({
        "required_per_variant": required,
        "current_min_per_variant": current_min,
        "progress": min(1.0, current_min / required) if required else None,
        "daily_visitors": daily,
        "detectable_mde_now": _safe(stats.minimum_detectable_effect(baseline, current_min, conf, power, comparisons)),
    })
    if required and daily:
        remaining = max(0, required * k - total)
        out["est_days_remaining"] = math.ceil(remaining / daily) if remaining else 0
    best = max(primary_report["variations"][1:], key=lambda r: r["rate"], default=None)
    if best:
        out["observed_power"] = _safe(stats.achieved_power(
            baseline, best["rate"], visitors.get(ordered[0].id, 0), best["visitors"], conf))
    return out


def _recommend(report, primary, cfg, exp) -> dict:
    if not primary:
        return {"status": "no_goal", "message": "Add a primary goal to evaluate this experiment."}
    rows = primary["variations"]
    min_conv = int(cfg["min_conversions"])
    if report["srm"].get("mismatch"):
        return {"status": "srm_warning",
                "message": (f"Sample ratio mismatch (p={report['srm']['p_value']:.2g}). Traffic split doesn't match "
                            "configured weights — check redirects, bot traffic, caching or targeting before trusting results.")}
    if any(r["visitors"] < 100 or r["conversions"] < min_conv for r in rows):
        return {"status": "collecting", "message": (f"Collecting data: each variation needs ≥100 visitors and "
                                                    f"≥{min_conv} conversions on the primary goal before any call is made.")}
    sig = [r for r in rows[1:] if r.get("significant")]
    winners = sorted([r for r in sig if r["direction"] == "up"], key=lambda r: r["rate"], reverse=True)
    losers = [r for r in sig if r["direction"] == "down"]
    runtime_ok = report["runtime_days"] >= float(cfg["min_runtime_days"])
    pw = report.get("power", {})
    if winners:
        w = winners[0]
        lift = f"{w['lift'] * 100:+.1f}%" if w.get("lift") is not None else "positive"
        if not runtime_ok:
            return {"status": "trending_winner", "variation_id": w["variation_id"],
                    "message": (f"'{w['name']}' is significant ({lift}) but the test has run "
                                f"{report['runtime_days']:.1f} of {cfg['min_runtime_days']} minimum days. Keep running "
                                "through a full business cycle to avoid novelty/day-of-week bias.")}
        return {"status": "winner", "variation_id": w["variation_id"],
                "message": f"'{w['name']}' wins on the primary goal ({lift} relative lift)."}
    if losers and len(losers) == len(rows) - 1:
        return {"status": "loser", "message": "All variations perform significantly worse than control. Keep control."}
    if pw.get("progress") is not None and pw["progress"] >= 1 and runtime_ok:
        return {"status": "inconclusive",
                "message": (f"Reached planned sample size with no significant difference. Any true effect is likely "
                            f"smaller than ±{pw.get('detectable_mde_now', 0) * 100:.1f}%. Stop and iterate on a bolder hypothesis.")}
    eta = pw.get("est_days_remaining")
    return {"status": "keep_running",
            "message": "No significant difference yet. Keep running" + (f" (~{eta} more days to reach planned sample)." if eta else ".")}


def _main_effects(exp, ordered, visitors, gconv, conf) -> list[dict]:
    """Per-factor marginal performance for full-factorial MVT."""
    out = []
    for fi, factor in enumerate(exp.factors):
        levels = factor.get("levels", [])
        agg = []
        for li, level in enumerate(levels):
            n = c = 0
            for v in ordered:
                fl = v.factor_levels or []
                if fi < len(fl) and fl[fi] == li:
                    n += visitors.get(v.id, 0)
                    c += gconv.get(v.id, {}).get("unique", 0)
            agg.append({"level": li, "name": level.get("name", f"Level {li}"), "visitors": n,
                        "conversions": c, "rate": c / n if n else 0.0})
        base = agg[0] if agg else None
        for a in agg[1:]:
            z, p = stats.two_proportion_z_test(base["conversions"], base["visitors"], a["conversions"], a["visitors"])
            a["lift"] = (a["rate"] / base["rate"] - 1) if base["rate"] else None
            a["p_value"] = p
            a["significant"] = p < (1 - conf)
        rates = [a["rate"] for a in agg]
        out.append({"factor": factor.get("name", f"Factor {fi + 1}"), "levels": agg,
                    "importance": (max(rates) - min(rates)) if rates else 0})
    total = sum(f["importance"] for f in out) or 1
    for f in out:
        f["importance_share"] = f["importance"] / total
    return out


def _timeseries(db: Session, exp, ordered, goal_id) -> dict:
    day = func.date(Assignment.first_seen)
    vis = db.query(day, Assignment.variation_id, func.count(Assignment.id)) \
        .filter(Assignment.experiment_id == exp.id).group_by(day, Assignment.variation_id).all()
    cday = func.date(Conversion.first_at)
    cv = db.query(cday, Conversion.variation_id, func.count(Conversion.id)) \
        .filter(Conversion.experiment_id == exp.id, Conversion.goal_id == goal_id) \
        .group_by(cday, Conversion.variation_id).all()
    days = sorted({str(d) for d, _, _ in vis} | {str(d) for d, _, _ in cv})
    vmap = {(str(d), v): n for d, v, n in vis}
    cmap = {(str(d), v): n for d, v, n in cv}
    series = []
    for v in ordered:
        cum_n = cum_c = 0
        points = []
        for d in days:
            cum_n += vmap.get((d, v.id), 0)
            cum_c += cmap.get((d, v.id), 0)
            points.append({"date": d, "visitors": vmap.get((d, v.id), 0), "conversions": cmap.get((d, v.id), 0),
                           "cum_visitors": cum_n, "cum_conversions": cum_c,
                           "cum_rate": cum_c / cum_n if cum_n else 0.0})
        series.append({"variation_id": v.id, "name": v.name, "points": points})
    return {"days": days, "series": series}


def _segments(db: Session, exp, ordered, goal_id, conf) -> dict:
    out = {}
    for dim in ("device", "browser", "is_new"):
        col = getattr(Assignment, dim)
        vis = db.query(col, Assignment.variation_id, func.count(Assignment.id)) \
            .filter(Assignment.experiment_id == exp.id).group_by(col, Assignment.variation_id).all()
        cv = db.query(col, Conversion.variation_id, func.count(Conversion.id)) \
            .join(Assignment, (Assignment.experiment_id == Conversion.experiment_id)
                  & (Assignment.visitor_id == Conversion.visitor_id)) \
            .filter(Conversion.experiment_id == exp.id, Conversion.goal_id == goal_id) \
            .group_by(col, Conversion.variation_id).all()
        cmap = {(s, v): n for s, v, n in cv}
        segs = defaultdict(list)
        for s, v, n in vis:
            segs[s].append((v, n))
        rows = []
        for seg, pairs in segs.items():
            nm = dict(pairs)
            n_c, c_c = nm.get(ordered[0].id, 0), cmap.get((seg, ordered[0].id), 0)
            vrows = []
            for v in ordered:
                n, c = nm.get(v.id, 0), cmap.get((seg, v.id), 0)
                r = {"variation_id": v.id, "name": v.name, "visitors": n, "conversions": c,
                     "rate": c / n if n else 0.0}
                if v.id != ordered[0].id:
                    r["lift"] = (r["rate"] / (c_c / n_c) - 1) if n_c and c_c else None
                    r["p_value"] = stats.two_proportion_z_test(c_c, n_c, c, n)[1]
                vrows.append(r)
            label = ("new" if seg else "returning") if dim == "is_new" else (seg or "unknown")
            rows.append({"segment": label, "variations": vrows})
        out[dim] = rows
    out["note"] = "Segment results are exploratory — not corrected for multiple comparisons."
    return out


def click_report(db: Session, exp: Experiment, limit_events: int = 200_000) -> dict:
    """Top clicked elements per variation (from click-tracking events)."""
    q = db.query(Event.selector, Event.element_text, Event.props, Event.x, Event.y) \
        .filter(Event.site_id == exp.site_id, Event.type == "click")
    if exp.started_at:
        q = q.filter(Event.ts >= exp.started_at)
    if exp.ended_at:
        q = q.filter(Event.ts <= exp.ended_at)
    counts: dict[int, Counter] = defaultdict(Counter)
    texts: dict[str, str] = {}
    points: dict[int, list] = defaultdict(list)
    key = str(exp.id)
    for sel, text, props, x, y in q.order_by(Event.id.desc()).limit(limit_events):
        var_id = (props or {}).get("exps", {}).get(key)
        if not var_id:
            continue
        counts[int(var_id)][sel] += 1
        texts.setdefault(sel, text or "")
        if x is not None and y is not None and len(points[int(var_id)]) < 5000:
            points[int(var_id)].append([round(x, 4), round(y)])
    return {
        "variations": [{
            "variation_id": v.id, "name": v.name,
            "top_elements": [{"selector": s, "text": texts.get(s, ""), "clicks": n}
                             for s, n in counts[v.id].most_common(25)],
            "points": points[v.id],
        } for v in exp.variations]
    }


def bandit_reweight(db: Session, exp: Experiment) -> list[float] | None:
    """Thompson-sampling reallocation on the primary goal."""
    goal_id = exp.primary_goal_id or next((g.id for g in exp.goals if g.is_primary), None)
    if not goal_id or not exp.variations:
        return None
    visitors = dict(db.query(Assignment.variation_id, func.count(Assignment.id))
                    .filter(Assignment.experiment_id == exp.id).group_by(Assignment.variation_id).all())
    convs = dict(db.query(Conversion.variation_id, func.count(Conversion.id))
                 .filter(Conversion.experiment_id == exp.id, Conversion.goal_id == goal_id)
                 .group_by(Conversion.variation_id).all())
    arms = [(convs.get(v.id, 0), visitors.get(v.id, 0)) for v in exp.variations]
    weights = stats.thompson_weights(arms)
    for v, w in zip(exp.variations, weights):
        v.weight = round(w * 100, 3)
    exp.bandit_updated_at = utcnow()
    return weights


def as_dt(s: str | None) -> datetime | None:
    if not s:
        return None
    return datetime.fromisoformat(s.replace("Z", ""))
