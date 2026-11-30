from fastapi import HTTPException
from sqlalchemy.orm import Session

from ..models import Experiment, Goal, Site, Variation


def get_site(db: Session, site_id: int) -> Site:
    site = db.get(Site, site_id)
    if not site:
        raise HTTPException(404, "Site not found")
    return site


def get_experiment(db: Session, exp_id: int) -> Experiment:
    exp = db.get(Experiment, exp_id)
    if not exp:
        raise HTTPException(404, "Experiment not found")
    return exp


def get_variation(db: Session, var_id: int) -> Variation:
    v = db.get(Variation, var_id)
    if not v:
        raise HTTPException(404, "Variation not found")
    return v


def get_goal(db: Session, goal_id: int) -> Goal:
    g = db.get(Goal, goal_id)
    if not g:
        raise HTTPException(404, "Goal not found")
    return g


def iso(dt):
    return dt.isoformat() + "Z" if dt else None


def site_dict(s: Site, counts: dict | None = None) -> dict:
    from ..snippet import site_settings
    return {"id": s.id, "name": s.name, "site_key": s.site_key, "domains": s.domains or [], "active": s.active,
            "settings": site_settings(s), "created_at": iso(s.created_at), **(counts or {})}


def variation_dict(v: Variation) -> dict:
    return {"id": v.id, "experiment_id": v.experiment_id, "key": v.key, "name": v.name, "description": v.description,
            "is_control": v.is_control, "weight": v.weight, "css": v.css, "js": v.js, "redirect_url": v.redirect_url,
            "changes": v.changes or [], "factor_levels": v.factor_levels or [], "ai_generated": v.ai_generated,
            "approved": v.approved}


def goal_dict(g: Goal) -> dict:
    return {"id": g.id, "experiment_id": g.experiment_id, "name": g.name, "type": g.type, "selector": g.selector,
            "url_rules": g.url_rules or [], "event_name": g.event_name, "threshold": g.threshold,
            "is_primary": g.is_primary}


def experiment_dict(e: Experiment, full: bool = True) -> dict:
    d = {"id": e.id, "site_id": e.site_id, "name": e.name, "type": e.type, "allocation": e.allocation,
         "status": e.status, "hypothesis": e.hypothesis, "description": e.description,
         "traffic_percent": e.traffic_percent, "started_at": iso(e.started_at), "ended_at": iso(e.ended_at),
         "created_at": iso(e.created_at), "updated_at": iso(e.updated_at),
         "winner_variation_id": e.winner_variation_id, "primary_goal_id": e.primary_goal_id,
         "variation_count": len(e.variations), "goal_count": len(e.goals)}
    if full:
        d.update({"url_rules": e.url_rules or [], "audience": e.audience or {},
                  "exclusion_group": e.exclusion_group, "factors": e.factors or [], "settings": e.settings or {},
                  "activation": e.activation, "global_css": e.global_css, "global_js": e.global_js,
                  "variations": [variation_dict(v) for v in e.variations],
                  "goals": [goal_dict(g) for g in e.goals]})
    return d
