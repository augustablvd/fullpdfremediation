import csv
import io
import json

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import stats
from ..analysis import analyze, as_dt, click_report
from ..db import get_db
from ..models import Assignment, Conversion, Event, Experiment, User
from ..security import current_user
from .common import get_experiment, iso

router = APIRouter(prefix="/api", tags=["results"])


@router.get("/experiments/{exp_id}/results")
def results(exp_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    return analyze(db, get_experiment(db, exp_id))


@router.get("/experiments/{exp_id}/clicks")
def clicks(exp_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    return click_report(db, get_experiment(db, exp_id))


# ------------------------------------------------------------- calculators --
class PlanIn(BaseModel):
    baseline_rate: float          # 0.035 = 3.5%
    mde: float                    # relative, 0.10 = 10%
    daily_visitors: float
    variations: int = 2
    traffic_percent: float = 100
    confidence: float = 0.95
    power: float = 0.8
    correction: bool = True


@router.post("/tools/sample-size")
def sample_size(body: PlanIn, _: User = Depends(current_user)):
    if not 0 < body.baseline_rate < 1:
        raise HTTPException(400, "baseline_rate must be between 0 and 1")
    plan = stats.plan_test(body.baseline_rate, body.mde, body.daily_visitors, body.variations,
                           body.traffic_percent, body.confidence, body.power, body.correction)
    # MDE you could detect in 1, 2, 4 and 8 weeks with this traffic — helps set realistic goals.
    eligible = body.daily_visitors * body.traffic_percent / 100
    comps = max(1, body.variations - 1) if body.correction else 1
    plan["mde_by_duration"] = [
        {"weeks": w, "mde": stats.minimum_detectable_effect(
            body.baseline_rate, int(eligible * 7 * w / body.variations), body.confidence, body.power, comps)}
        for w in (1, 2, 4, 8)]
    return plan


class SignificanceIn(BaseModel):
    control_visitors: int
    control_conversions: int
    variant_visitors: int
    variant_conversions: int
    confidence: float = 0.95


@router.post("/tools/significance")
def significance(body: SignificanceIn, _: User = Depends(current_user)):
    a, b = (body.control_conversions, body.control_visitors), (body.variant_conversions, body.variant_visitors)
    z, p = stats.two_proportion_z_test(a[0], a[1], b[0], b[1])
    bayes = stats.bayesian_summary([a, b])
    ra = a[0] / a[1] if a[1] else 0
    rb = b[0] / b[1] if b[1] else 0
    return {
        "control_rate": ra, "variant_rate": rb,
        "lift": (rb / ra - 1) if ra else None,
        "lift_ci": stats.relative_lift_interval(a[0], a[1], b[0], b[1], body.confidence),
        "abs_diff_ci": stats.diff_interval(a[0], a[1], b[0], b[1], body.confidence),
        "z": z, "p_value": p, "significant": p < 1 - body.confidence,
        "prob_beat_control": bayes[1]["prob_beat_control"],
        "srm": stats.srm_check([a[1], b[1]], [1, 1]),
        "power": stats.achieved_power(ra, rb, a[1], b[1], body.confidence) if ra else None,
    }


# ------------------------------------------------------------------ export --
EVENT_COLUMNS = ["id", "ts", "type", "visitor_id", "session_id", "experiment_id", "variation_id", "goal_id", "url",
                 "selector", "element_text", "x", "y", "value", "device", "browser", "country", "referrer", "props"]


def _rows_events(db: Session, q):
    for e in q.yield_per(2000):
        yield {"id": e.id, "ts": iso(e.ts), "type": e.type, "visitor_id": e.visitor_id, "session_id": e.session_id,
               "experiment_id": e.experiment_id, "variation_id": e.variation_id, "goal_id": e.goal_id,
               "url": e.url, "selector": e.selector, "element_text": e.element_text, "x": e.x, "y": e.y,
               "value": e.value, "device": e.device, "browser": e.browser, "country": e.country,
               "referrer": e.referrer, "props": e.props}


def _stream(rows, columns: list[str], fmt: str, filename: str) -> StreamingResponse:
    if fmt == "csv":
        def gen():
            buf = io.StringIO()
            w = csv.DictWriter(buf, fieldnames=columns, extrasaction="ignore")
            w.writeheader()
            yield buf.getvalue()
            for r in rows:
                buf.seek(0)
                buf.truncate()
                w.writerow({k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in r.items()})
                yield buf.getvalue()
        media = "text/csv"
    elif fmt == "ndjson":
        def gen():
            for r in rows:
                yield json.dumps(r, default=str) + "\n"
        media = "application/x-ndjson"
    elif fmt == "json":
        def gen():
            yield "["
            first = True
            for r in rows:
                yield ("" if first else ",") + json.dumps(r, default=str)
                first = False
            yield "]"
        media = "application/json"
    else:
        raise HTTPException(400, "format must be csv, json or ndjson")
    return StreamingResponse(gen(), media_type=media,
                             headers={"Content-Disposition": f'attachment; filename="{filename}.{fmt}"'})


@router.get("/export/events")
def export_events(site_id: int, experiment_id: int | None = None, type: str | None = None,
                  start: str | None = Query(None, alias="from"), end: str | None = Query(None, alias="to"),
                  format: str = "csv", _: User = Depends(current_user), db: Session = Depends(get_db)):
    """Raw event stream (exposures, pageviews, clicks, goals, custom events)."""
    q = db.query(Event).filter(Event.site_id == site_id)
    if experiment_id:
        q = q.filter(Event.experiment_id == experiment_id)
    if type:
        q = q.filter(Event.type.in_(type.split(",")))
    if start:
        q = q.filter(Event.ts >= as_dt(start))
    if end:
        q = q.filter(Event.ts <= as_dt(end))
    return _stream(_rows_events(db, q.order_by(Event.id)), EVENT_COLUMNS, format, f"events_site{site_id}")


@router.get("/experiments/{exp_id}/export/{kind}")
def export_experiment(exp_id: int, kind: str, format: str = "csv", _: User = Depends(current_user),
                      db: Session = Depends(get_db)):
    exp: Experiment = get_experiment(db, exp_id)
    names = {v.id: v.key for v in exp.variations}
    gnames = {g.id: g.name for g in exp.goals}
    if kind == "assignments":
        cols = ["visitor_id", "variation_id", "variation_key", "first_seen", "device", "browser", "country",
                "source", "is_new"]
        q = db.query(Assignment).filter_by(experiment_id=exp.id).order_by(Assignment.id)
        rows = ({"visitor_id": a.visitor_id, "variation_id": a.variation_id, "variation_key": names.get(a.variation_id),
                 "first_seen": iso(a.first_seen), "device": a.device, "browser": a.browser, "country": a.country,
                 "source": a.source, "is_new": a.is_new} for a in q.yield_per(2000))
    elif kind == "conversions":
        cols = ["visitor_id", "variation_id", "variation_key", "goal_id", "goal_name", "first_at", "count", "revenue"]
        q = db.query(Conversion).filter_by(experiment_id=exp.id).order_by(Conversion.id)
        rows = ({"visitor_id": c.visitor_id, "variation_id": c.variation_id, "variation_key": names.get(c.variation_id),
                 "goal_id": c.goal_id, "goal_name": gnames.get(c.goal_id), "first_at": iso(c.first_at),
                 "count": c.count, "revenue": c.revenue} for c in q.yield_per(2000))
    elif kind == "events":
        q = db.query(Event).filter_by(experiment_id=exp.id).order_by(Event.id)
        return _stream(_rows_events(db, q), EVENT_COLUMNS, format, f"experiment{exp.id}_events")
    elif kind == "summary":
        report = analyze(db, exp, include_series=False)
        cols = ["goal", "goal_type", "variation", "is_control", "visitors", "conversions", "rate", "rate_ci_low",
                "rate_ci_high", "lift", "lift_ci_low", "lift_ci_high", "p_value", "p_adjusted", "seq_p_value",
                "prob_beat_control", "prob_best", "significant", "revenue_total", "revenue_per_visitor"]
        rows = []
        for g in report["goals"]:
            for r in g["variations"]:
                rows.append({"goal": g["name"], "goal_type": g["type"], "variation": r["name"],
                             "is_control": r["is_control"], "visitors": r["visitors"], "conversions": r["conversions"],
                             "rate": r["rate"], "rate_ci_low": r["rate_ci"][0], "rate_ci_high": r["rate_ci"][1],
                             "lift": r.get("lift"), "lift_ci_low": (r.get("lift_ci") or [None, None])[0],
                             "lift_ci_high": (r.get("lift_ci") or [None, None])[1], "p_value": r.get("p_value"),
                             "p_adjusted": r.get("p_adjusted"), "seq_p_value": r.get("seq_p_value"),
                             "prob_beat_control": r.get("prob_beat_control"), "prob_best": r.get("prob_best"),
                             "significant": r.get("significant"),
                             "revenue_total": (r.get("revenue") or {}).get("total"),
                             "revenue_per_visitor": (r.get("revenue") or {}).get("per_visitor")})
        if format == "json":
            return report
    else:
        raise HTTPException(404, "Unknown export (assignments, conversions, events, summary)")
    return _stream(rows, cols, format, f"experiment{exp.id}_{kind}")
