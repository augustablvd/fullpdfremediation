import itertools
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Assignment, Conversion, Event, Experiment, Goal, User, Variation, utcnow
from ..security import audit, current_user, require_role
from ..snippet import invalidate, make_preview_token
from .common import experiment_dict, get_experiment, get_goal, get_site, get_variation, goal_dict, variation_dict

router = APIRouter(prefix="/api", tags=["experiments"])

EXPERIMENT_TYPES = {"ab", "mvt", "split_url"}
GOAL_TYPES = {"click", "pageview", "form_submit", "custom", "revenue", "scroll_depth", "time_on_page", "engagement"}
URL_RULE_TYPES = {"all", "exact", "contains", "starts_with", "regex", "simple"}
CHANGE_ACTIONS = {"text", "html", "attr", "style", "hide", "remove", "image", "link", "class_add", "class_remove",
                  "insert_before", "insert_after", "prepend", "append"}
MAX_MVT_COMBINATIONS = 64


def _changed(db: Session, exp: Experiment) -> None:
    invalidate(exp.site.site_key)


def _validate_rules(rules: list) -> list:
    out = []
    for r in rules or []:
        t = r.get("type", "simple")
        if t not in URL_RULE_TYPES:
            raise HTTPException(400, f"Unknown URL rule type '{t}'")
        if t == "regex":
            try:
                re.compile(r.get("value", ""))
            except re.error as e:
                raise HTTPException(400, f"Invalid regex: {e}")
        out.append({"type": t, "value": r.get("value", ""), "include": r.get("include", True) is not False})
    return out


def _validate_changes(changes: list) -> list:
    out = []
    for c in changes or []:
        if c.get("action") not in CHANGE_ACTIONS:
            raise HTTPException(400, f"Unknown change action '{c.get('action')}'")
        if not c.get("selector"):
            raise HTTPException(400, "Each change needs a selector")
        out.append({"selector": c["selector"], "action": c["action"], "name": c.get("name", ""),
                    "value": c.get("value", "")})
    return out


# ------------------------------------------------------------- experiments --
class ExperimentIn(BaseModel):
    name: str
    type: str = "ab"
    hypothesis: str = ""
    description: str = ""
    allocation: str = "fixed"
    url_rules: list = Field(default_factory=list)
    audience: dict = Field(default_factory=dict)
    traffic_percent: float = 100
    exclusion_group: str = ""
    activation: str = "immediate"
    settings: dict = Field(default_factory=dict)
    control_url: str = ""  # split URL convenience


class ExperimentPatch(BaseModel):
    name: str | None = None
    hypothesis: str | None = None
    description: str | None = None
    allocation: str | None = None
    url_rules: list | None = None
    audience: dict | None = None
    traffic_percent: float | None = None
    exclusion_group: str | None = None
    activation: str | None = None
    settings: dict | None = None
    global_css: str | None = None
    global_js: str | None = None
    primary_goal_id: int | None = None


@router.get("/sites/{site_id}/experiments")
def list_experiments(site_id: int, status: str | None = None, _: User = Depends(current_user),
                     db: Session = Depends(get_db)):
    get_site(db, site_id)
    q = db.query(Experiment).filter(Experiment.site_id == site_id)
    if status:
        q = q.filter(Experiment.status == status)
    return [experiment_dict(e, full=False) for e in q.order_by(Experiment.id.desc())]


@router.post("/sites/{site_id}/experiments")
def create_experiment(site_id: int, body: ExperimentIn, user: User = Depends(require_role("editor")),
                      db: Session = Depends(get_db)):
    site = get_site(db, site_id)
    if body.type not in EXPERIMENT_TYPES:
        raise HTTPException(400, "type must be ab, mvt or split_url")
    if body.allocation not in ("fixed", "bandit"):
        raise HTTPException(400, "allocation must be fixed or bandit")
    if body.activation not in ("immediate", "manual", "spa"):
        raise HTTPException(400, "activation must be immediate, manual or spa")
    rules = _validate_rules(body.url_rules)
    if not rules and body.control_url:
        rules = [{"type": "simple", "value": body.control_url, "include": True}]
    exp = Experiment(site_id=site.id, name=body.name.strip() or "Untitled experiment", type=body.type,
                     hypothesis=body.hypothesis, description=body.description, allocation=body.allocation,
                     url_rules=rules, audience=body.audience, activation=body.activation,
                     traffic_percent=max(0.0, min(100.0, body.traffic_percent)),
                     exclusion_group=body.exclusion_group.strip(), settings=body.settings, status="draft")
    db.add(exp)
    db.flush()
    if body.type == "mvt":
        exp.factors = [
            {"name": "Headline", "levels": [{"name": "Original"}, {"name": "Variant B"}]},
            {"name": "Call to action", "levels": [{"name": "Original"}, {"name": "Variant B"}]},
        ]
        _regenerate_mvt(db, exp)
    else:
        db.add(Variation(experiment_id=exp.id, key="control", name="Control (original)", is_control=True, weight=50))
        db.add(Variation(experiment_id=exp.id, key="b", name="Variation B", weight=50))
    audit(db, user, "experiment.create", "experiment", exp.id, name=exp.name, type=exp.type)
    db.commit()
    db.refresh(exp)
    return experiment_dict(exp)


@router.get("/experiments/{exp_id}")
def read_experiment(exp_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    return experiment_dict(get_experiment(db, exp_id))


@router.patch("/experiments/{exp_id}")
def update_experiment(exp_id: int, body: ExperimentPatch, user: User = Depends(require_role("editor")),
                      db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    data = body.model_dump(exclude_unset=True)
    if "url_rules" in data:
        data["url_rules"] = _validate_rules(data["url_rules"])
    if "traffic_percent" in data:
        data["traffic_percent"] = max(0.0, min(100.0, data["traffic_percent"]))
    if "allocation" in data and data["allocation"] not in ("fixed", "bandit"):
        raise HTTPException(400, "allocation must be fixed or bandit")
    if "settings" in data:
        merged = dict(exp.settings or {})
        merged.update(data["settings"])
        data["settings"] = merged
    if "primary_goal_id" in data and data["primary_goal_id"] is not None:
        if data["primary_goal_id"] not in {g.id for g in exp.goals}:
            raise HTTPException(400, "Goal does not belong to this experiment")
        for g in exp.goals:
            g.is_primary = g.id == data["primary_goal_id"]
    for k, v in data.items():
        setattr(exp, k, v)
    audit(db, user, "experiment.update", "experiment", exp.id, fields=sorted(data), while_running=exp.status == "running")
    db.commit()
    _changed(db, exp)
    return experiment_dict(exp)


@router.delete("/experiments/{exp_id}")
def delete_experiment(exp_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if exp.status == "running":
        raise HTTPException(400, "Pause or stop the experiment before deleting it")
    key = exp.site.site_key
    db.delete(exp)
    audit(db, user, "experiment.delete", "experiment", exp_id)
    db.commit()
    invalidate(key)
    return {"ok": True}


def _launch_checks(exp: Experiment) -> list[str]:
    problems = []
    if len(exp.variations) < 2:
        problems.append("Add at least two variations.")
    if not any(v.is_control for v in exp.variations):
        problems.append("Mark one variation as control.")
    if not exp.goals:
        problems.append("Add at least one goal.")
    elif not (exp.primary_goal_id or any(g.is_primary for g in exp.goals)):
        problems.append("Choose a primary goal.")
    if any(not v.approved for v in exp.variations):
        problems.append("Review and approve AI-generated variations before launch.")
    if exp.type == "split_url" and any(not v.is_control and not v.redirect_url for v in exp.variations):
        problems.append("Every split-URL variation needs a redirect URL.")
    if sum(max(v.weight, 0) for v in exp.variations) <= 0:
        problems.append("Traffic weights must add up to more than zero.")
    return problems


@router.post("/experiments/{exp_id}/start")
def start_experiment(exp_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if exp.status not in ("draft", "paused"):
        raise HTTPException(400, f"Cannot start an experiment that is {exp.status}. Duplicate it instead.")
    problems = _launch_checks(exp)
    if problems:
        raise HTTPException(400, " ".join(problems))
    if not exp.primary_goal_id:
        exp.primary_goal_id = next(g.id for g in exp.goals if g.is_primary)
    if exp.status == "draft":
        exp.started_at = utcnow()
    exp.status = "running"
    audit(db, user, "experiment.start", "experiment", exp.id)
    db.commit()
    _changed(db, exp)
    warning = None if exp.site.active else "Site is not activated — flip the activation switch to serve this experiment."
    return {**experiment_dict(exp), "warning": warning}


@router.post("/experiments/{exp_id}/pause")
def pause_experiment(exp_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if exp.status != "running":
        raise HTTPException(400, "Only running experiments can be paused")
    exp.status = "paused"
    audit(db, user, "experiment.pause", "experiment", exp.id)
    db.commit()
    _changed(db, exp)
    return experiment_dict(exp)


class StopIn(BaseModel):
    winner_variation_id: int | None = None


@router.post("/experiments/{exp_id}/stop")
def stop_experiment(exp_id: int, body: StopIn, user: User = Depends(require_role("editor")),
                    db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if exp.status not in ("running", "paused"):
        raise HTTPException(400, "Experiment is not running")
    if body.winner_variation_id and body.winner_variation_id not in {v.id for v in exp.variations}:
        raise HTTPException(400, "Winner must be one of this experiment's variations")
    exp.status = "completed"
    exp.ended_at = utcnow()
    exp.winner_variation_id = body.winner_variation_id
    audit(db, user, "experiment.stop", "experiment", exp.id, winner=body.winner_variation_id)
    db.commit()
    _changed(db, exp)
    return experiment_dict(exp)


@router.post("/experiments/{exp_id}/archive")
def archive_experiment(exp_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if exp.status == "running":
        raise HTTPException(400, "Stop the experiment first")
    exp.status = "archived"
    audit(db, user, "experiment.archive", "experiment", exp.id)
    db.commit()
    return experiment_dict(exp)


@router.post("/experiments/{exp_id}/duplicate")
def duplicate_experiment(exp_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    src = get_experiment(db, exp_id)
    exp = Experiment(site_id=src.site_id, name=f"{src.name} (copy)", type=src.type, allocation=src.allocation,
                     hypothesis=src.hypothesis, description=src.description, url_rules=src.url_rules,
                     audience=src.audience, traffic_percent=src.traffic_percent, exclusion_group=src.exclusion_group,
                     factors=src.factors, settings=src.settings, activation=src.activation,
                     global_css=src.global_css, global_js=src.global_js, status="draft")
    db.add(exp)
    db.flush()
    for v in src.variations:
        db.add(Variation(experiment_id=exp.id, key=v.key, name=v.name, description=v.description,
                         is_control=v.is_control, weight=v.weight, css=v.css, js=v.js, redirect_url=v.redirect_url,
                         changes=v.changes, factor_levels=v.factor_levels, ai_generated=v.ai_generated,
                         approved=v.approved))
    primary_name = None
    for g in src.goals:
        ng = Goal(experiment_id=exp.id, name=g.name, type=g.type, selector=g.selector, url_rules=g.url_rules,
                  event_name=g.event_name, threshold=g.threshold, is_primary=g.is_primary)
        db.add(ng)
        if g.is_primary:
            primary_name = ng
    db.flush()
    if primary_name:
        exp.primary_goal_id = primary_name.id
    audit(db, user, "experiment.duplicate", "experiment", exp.id, source=src.id)
    db.commit()
    db.refresh(exp)
    return experiment_dict(exp)


@router.delete("/experiments/{exp_id}/data")
def reset_data(exp_id: int, user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    """Wipe collected data (e.g. after QA traffic). Irreversible."""
    exp = get_experiment(db, exp_id)
    db.query(Conversion).filter_by(experiment_id=exp.id).delete()
    db.query(Assignment).filter_by(experiment_id=exp.id).delete()
    db.query(Event).filter_by(experiment_id=exp.id).delete()
    if exp.status == "running":
        exp.started_at = utcnow()
    audit(db, user, "experiment.reset_data", "experiment", exp.id)
    db.commit()
    return {"ok": True}


class PreviewIn(BaseModel):
    variation_key: str
    url: str = ""


@router.post("/experiments/{exp_id}/preview")
def preview_link(exp_id: int, body: PreviewIn, _: User = Depends(current_user), db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if body.variation_key not in {v.key for v in exp.variations}:
        raise HTTPException(400, "Unknown variation")
    token = make_preview_token(exp.id, body.variation_key)
    url = body.url or next((r["value"] for r in exp.url_rules or [] if r.get("include", True)
                            and r.get("type") in ("simple", "exact") and r.get("value", "").startswith("http")), "")
    link = None
    if url:
        base, _, frag = url.partition("#")
        link = base + ("&" if "?" in base else "?") + "ll_preview=" + token + (("#" + frag) if frag else "")
    return {"token": token, "url": link,
            "note": "Preview links work for 72h, show drafts, and never record data. Add ?ll_preview=0 to exit."}


# -------------------------------------------------------------- variations --
class VariationIn(BaseModel):
    name: str
    key: str = ""
    description: str = ""
    weight: float = 50
    css: str = ""
    js: str = ""
    redirect_url: str = ""
    changes: list = Field(default_factory=list)
    is_control: bool = False


class VariationPatch(BaseModel):
    name: str | None = None
    description: str | None = None
    weight: float | None = None
    css: str | None = None
    js: str | None = None
    redirect_url: str | None = None
    changes: list | None = None
    is_control: bool | None = None


def _slug(text: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")[:40] or "variation"
    key, i = base, 2
    while key in taken:
        key, i = f"{base}_{i}", i + 1
    return key


@router.post("/experiments/{exp_id}/variations")
def add_variation(exp_id: int, body: VariationIn, user: User = Depends(require_role("editor")),
                  db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if exp.type == "mvt":
        raise HTTPException(400, "MVT variations are generated from factors — edit the factors instead")
    taken = {v.key for v in exp.variations}
    key = body.key if body.key and body.key not in taken else _slug(body.key or body.name, taken)
    v = Variation(experiment_id=exp.id, key=key, name=body.name, description=body.description,
                  weight=max(0, body.weight), css=body.css, js=body.js, redirect_url=body.redirect_url.strip(),
                  changes=_validate_changes(body.changes), is_control=body.is_control)
    if body.is_control:
        for other in exp.variations:
            other.is_control = False
    db.add(v)
    db.flush()
    audit(db, user, "variation.create", "variation", v.id, experiment=exp.id, while_running=exp.status == "running")
    db.commit()
    _changed(db, exp)
    return variation_dict(v)


@router.patch("/variations/{var_id}")
def update_variation(var_id: int, body: VariationPatch, user: User = Depends(require_role("editor")),
                     db: Session = Depends(get_db)):
    v = get_variation(db, var_id)
    data = body.model_dump(exclude_unset=True)
    if "changes" in data:
        data["changes"] = _validate_changes(data["changes"])
    if "weight" in data:
        data["weight"] = max(0.0, data["weight"])
    if data.get("is_control"):
        for other in v.experiment.variations:
            other.is_control = other.id == v.id
    for k, val in data.items():
        setattr(v, k, val)
    audit(db, user, "variation.update", "variation", v.id, fields=sorted(data),
          while_running=v.experiment.status == "running")
    db.commit()
    _changed(db, v.experiment)
    return variation_dict(v)


@router.post("/variations/{var_id}/approve")
def approve_variation(var_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    v = get_variation(db, var_id)
    v.approved = True
    audit(db, user, "variation.approve", "variation", v.id)
    db.commit()
    _changed(db, v.experiment)
    return variation_dict(v)


@router.delete("/variations/{var_id}")
def delete_variation(var_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    v = get_variation(db, var_id)
    exp = v.experiment
    if exp.status != "draft":
        raise HTTPException(400, "Variations can only be deleted while the experiment is a draft (set weight to 0 instead)")
    if v.is_control:
        raise HTTPException(400, "Cannot delete the control")
    db.delete(v)
    audit(db, user, "variation.delete", "variation", var_id)
    db.commit()
    _changed(db, exp)
    return {"ok": True}


# ------------------------------------------------------------------- MVT --
class FactorsIn(BaseModel):
    factors: list


def _regenerate_mvt(db: Session, exp: Experiment) -> None:
    factors = exp.factors or []
    sizes = [len(f.get("levels", [])) for f in factors]
    combos = list(itertools.product(*[range(n) for n in sizes])) if sizes and all(sizes) else []
    if len(combos) > MAX_MVT_COMBINATIONS:
        raise HTTPException(400, f"{len(combos)} combinations is too many (max {MAX_MVT_COMBINATIONS}). "
                                 "Each combination needs its own sample — reduce factors or levels.")
    existing = {tuple(v.factor_levels or []): v for v in exp.variations}
    keep = set()
    for combo in combos:
        css, js, changes, names = [], [], [], []
        for fi, li in enumerate(combo):
            level = factors[fi]["levels"][li]
            if level.get("css"):
                css.append(f"/* {factors[fi].get('name')}: {level.get('name')} */\n{level['css']}")
            if level.get("js"):
                js.append(f"// {factors[fi].get('name')}: {level.get('name')}\n{level['js']}")
            changes.extend(level.get("changes") or [])
            names.append(f"{factors[fi].get('name', f'F{fi + 1}')}: {level.get('name', li)}")
        is_control = all(li == 0 for li in combo)
        key = "control" if is_control else "c" + "".join(str(li) for li in combo)
        v = existing.get(combo)
        if not v:
            v = Variation(experiment_id=exp.id, key=key, weight=1.0)
            db.add(v)
        v.key, v.is_control, v.factor_levels = key, is_control, list(combo)
        v.name = "Control (all original)" if is_control else " / ".join(names)
        v.css, v.js, v.changes = "\n\n".join(css), "\n\n".join(js), _validate_changes(changes)
        keep.add(combo)
    for combo, v in existing.items():
        if combo not in keep:
            db.delete(v)


@router.put("/experiments/{exp_id}/factors")
def set_factors(exp_id: int, body: FactorsIn, user: User = Depends(require_role("editor")),
                db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    if exp.type != "mvt":
        raise HTTPException(400, "Only multivariate experiments have factors")
    if exp.status != "draft":
        raise HTTPException(400, "Factors can only change while the experiment is a draft")
    for f in body.factors:
        if not f.get("levels") or len(f["levels"]) < 2:
            raise HTTPException(400, f"Factor '{f.get('name')}' needs at least two levels (level 1 = original)")
    exp.factors = body.factors
    _regenerate_mvt(db, exp)
    audit(db, user, "experiment.factors", "experiment", exp.id)
    db.commit()
    db.refresh(exp)
    _changed(db, exp)
    return experiment_dict(exp)


# ------------------------------------------------------------------- goals --
class GoalIn(BaseModel):
    name: str
    type: str
    selector: str = ""
    url_rules: list = Field(default_factory=list)
    event_name: str = ""
    threshold: float = 0
    is_primary: bool = False


class GoalPatch(BaseModel):
    name: str | None = None
    selector: str | None = None
    url_rules: list | None = None
    event_name: str | None = None
    threshold: float | None = None
    is_primary: bool | None = None


def _check_goal(type_: str, selector: str, event_name: str):
    if type_ not in GOAL_TYPES:
        raise HTTPException(400, f"Goal type must be one of {sorted(GOAL_TYPES)}")
    if type_ == "click" and not selector:
        raise HTTPException(400, "Click goals need a CSS selector (comma-separate to track several elements)")
    if type_ == "custom" and not event_name:
        raise HTTPException(400, "Custom goals need an event name")


@router.post("/experiments/{exp_id}/goals")
def add_goal(exp_id: int, body: GoalIn, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    _check_goal(body.type, body.selector, body.event_name)
    g = Goal(experiment_id=exp.id, name=body.name, type=body.type, selector=body.selector.strip(),
             url_rules=_validate_rules(body.url_rules), event_name=body.event_name.strip(),
             threshold=body.threshold, is_primary=body.is_primary or not exp.goals)
    db.add(g)
    db.flush()
    if g.is_primary:
        for other in exp.goals:
            if other.id != g.id:
                other.is_primary = False
        exp.primary_goal_id = g.id
    audit(db, user, "goal.create", "goal", g.id, experiment=exp.id)
    db.commit()
    _changed(db, exp)
    return goal_dict(g)


class BulkClickGoalsIn(BaseModel):
    elements: list[dict]  # [{selector, text}] — e.g. from the element picker


@router.post("/experiments/{exp_id}/goals/bulk-click")
def bulk_click_goals(exp_id: int, body: BulkClickGoalsIn, user: User = Depends(require_role("editor")),
                     db: Session = Depends(get_db)):
    """Create one click goal per element in one go (multi-element click tracking)."""
    exp = get_experiment(db, exp_id)
    created = []
    existing = {g.selector for g in exp.goals if g.type == "click"}
    for el in body.elements:
        sel = (el.get("selector") or "").strip()
        if not sel or sel in existing:
            continue
        name = el.get("name") or ("Click: " + (el.get("text") or sel)[:60])
        g = Goal(experiment_id=exp.id, name=name, type="click", selector=sel, is_primary=False)
        db.add(g)
        existing.add(sel)
        created.append(g)
    db.flush()
    if created and not any(g.is_primary for g in exp.goals):
        created[0].is_primary = True
        exp.primary_goal_id = created[0].id
    audit(db, user, "goal.bulk_create", "experiment", exp.id, count=len(created))
    db.commit()
    _changed(db, exp)
    return [goal_dict(g) for g in created]


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: int, body: GoalPatch, user: User = Depends(require_role("editor")),
                db: Session = Depends(get_db)):
    g = get_goal(db, goal_id)
    data = body.model_dump(exclude_unset=True)
    if "url_rules" in data:
        data["url_rules"] = _validate_rules(data["url_rules"])
    if data.get("is_primary"):
        for other in g.experiment.goals:
            other.is_primary = other.id == g.id
        g.experiment.primary_goal_id = g.id
    for k, v in data.items():
        setattr(g, k, v)
    audit(db, user, "goal.update", "goal", g.id, fields=sorted(data))
    db.commit()
    _changed(db, g.experiment)
    return goal_dict(g)


@router.delete("/goals/{goal_id}")
def delete_goal(goal_id: int, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    g = get_goal(db, goal_id)
    exp = g.experiment
    if exp.primary_goal_id == g.id and exp.status == "running":
        raise HTTPException(400, "Cannot delete the primary goal of a running experiment")
    db.delete(g)
    if exp.primary_goal_id == goal_id:
        exp.primary_goal_id = None
    audit(db, user, "goal.delete", "goal", goal_id)
    db.commit()
    _changed(db, exp)
    return {"ok": True}
