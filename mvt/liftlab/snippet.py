"""Builds the per-site JavaScript bundle served to visitors."""
from __future__ import annotations

import hashlib
import hmac
import json
import threading
import time
from datetime import timedelta

from sqlalchemy.orm import Session, selectinload

from .analysis import bandit_reweight
from .config import BASE_DIR, settings
from .models import Experiment, Site, Variation, utcnow

RUNTIME_PATH = BASE_DIR / "static" / "snippet" / "runtime.js"
_runtime_cache: dict = {}
_config_cache: dict[str, tuple[float, dict]] = {}
_lock = threading.Lock()
CONFIG_TTL = 10  # seconds of in-process caching per site

DEFAULT_SITE_SETTINGS = {
    "antiFlicker": True,
    "antiFlickerMs": 2000,
    "clickTracking": True,
    "respectDnt": False,
    "requireConsent": False,
    "cookieDomain": "",
    "analytics": {"dataLayer": True, "ga4": True, "segment": True, "mixpanel": True,
                  "heap": True, "clarity": True, "hotjar": True, "eventName": "liftlab_exposure"},
}


def site_settings(site: Site) -> dict:
    merged = json.loads(json.dumps(DEFAULT_SITE_SETTINGS))
    for k, v in (site.settings or {}).items():
        if k == "analytics" and isinstance(v, dict):
            merged["analytics"].update(v)
        else:
            merged[k] = v
    return merged


def runtime_source() -> str:
    mtime = RUNTIME_PATH.stat().st_mtime
    if _runtime_cache.get("mtime") != mtime:
        _runtime_cache.update(mtime=mtime, src=RUNTIME_PATH.read_text())
    return _runtime_cache["src"]


def invalidate(site_key: str | None = None) -> None:
    with _lock:
        if site_key:
            _config_cache.pop(site_key, None)
        else:
            _config_cache.clear()


def _exp_payload(exp: Experiment, force_variations: list[Variation] | None = None) -> dict:
    variations = force_variations or exp.variations
    return {
        "id": exp.id, "key": f"exp{exp.id}", "name": exp.name, "type": exp.type,
        "activation": exp.activation, "urlRules": exp.url_rules or [], "audience": _audience(exp.audience or {}),
        "traffic": exp.traffic_percent, "group": exp.exclusion_group or "",
        "globalCss": exp.global_css or "", "globalJs": exp.global_js or "",
        "variations": [{
            "id": v.id, "key": v.key, "name": v.name, "control": v.is_control, "weight": v.weight,
            "css": v.css or "", "js": v.js or "", "redirect": v.redirect_url or "", "changes": v.changes or [],
        } for v in variations],
        "goals": [{
            "id": g.id, "name": g.name, "type": g.type, "selector": g.selector or "",
            "urlRules": g.url_rules or [], "eventName": g.event_name or "", "threshold": g.threshold or 0,
        } for g in exp.goals],
    }


def _audience(a: dict) -> dict:
    keymap = {"min_width": "minWidth", "max_width": "maxWidth", "referrer_contains": "referrerContains",
              "custom_js": "customJs"}
    return {keymap.get(k, k): v for k, v in a.items() if v not in (None, "", [])}


def build_config(db: Session, site: Site) -> dict:
    cached = _config_cache.get(site.site_key)
    if cached and time.time() - cached[0] < CONFIG_TTL:
        return cached[1]
    experiments = []
    if site.active:
        rows = (db.query(Experiment).options(selectinload(Experiment.variations), selectinload(Experiment.goals))
                .filter(Experiment.site_id == site.id, Experiment.status == "running").all())
        stale_before = utcnow() - timedelta(seconds=settings.bandit_interval_seconds)
        changed = False
        for exp in rows:
            if exp.allocation == "bandit" and (not exp.bandit_updated_at or exp.bandit_updated_at < stale_before):
                if bandit_reweight(db, exp):
                    changed = True
            # Only ship approved variations; unapproved AI drafts never reach visitors.
            if all(v.approved for v in exp.variations):
                experiments.append(_exp_payload(exp))
        if changed:
            db.commit()
    groups: dict[str, list[int]] = {}
    for e in experiments:
        if e["group"]:
            groups.setdefault(e["group"], []).append(e["id"])
    cfg = {
        "siteKey": site.site_key,
        "endpoint": settings.public_url,
        "domains": site.domains or [],
        "settings": site_settings(site),
        "experiments": experiments,
        "groups": groups,
    }
    with _lock:
        _config_cache[site.site_key] = (time.time(), cfg)
    return cfg


def render_bundle(cfg: dict) -> str:
    blob = json.dumps(cfg, separators=(",", ":")).replace("<", "\\u003c").replace("\u2028", "\\u2028") \
        .replace("\u2029", "\\u2029")
    return runtime_source().replace("/*__LIFTLAB_CONFIG__*/ null", blob, 1)


# ------------------------------------------------------------- preview links --
def make_preview_token(exp_id: int, variation_key: str, ttl_hours: int = 72) -> str:
    payload = f"{exp_id}.{variation_key}.{int(time.time()) + ttl_hours * 3600}"
    sig = hmac.new(settings.secret_key.encode(), payload.encode(), hashlib.sha256).hexdigest()[:24]
    return f"{payload}.{sig}"


def read_preview_token(token: str) -> tuple[int, str] | None:
    try:
        exp_id, var_key, exp_ts, sig = token.split(".")
        payload = f"{exp_id}.{var_key}.{exp_ts}"
        good = hmac.new(settings.secret_key.encode(), payload.encode(), hashlib.sha256).hexdigest()[:24]
        if not hmac.compare_digest(sig, good) or int(exp_ts) < time.time():
            return None
        return int(exp_id), var_key
    except Exception:
        return None


def build_preview_config(db: Session, site: Site, token: str) -> dict | None:
    parsed = read_preview_token(token)
    if not parsed:
        return None
    exp = db.get(Experiment, parsed[0])
    if not exp or exp.site_id != site.id:
        return None
    var = next((v for v in exp.variations if v.key == parsed[1]), None)
    if not var:
        return None
    base = dict(build_config(db, site))
    others = [e for e in base["experiments"] if e["id"] != exp.id]
    preview_exp = _exp_payload(exp)
    preview_exp["urlRules"] = []      # preview anywhere the link is opened
    preview_exp["audience"] = {}
    preview_exp["traffic"] = 100
    base.update({"experiments": [preview_exp] + others, "preview": {"experimentId": exp.id, "variationKey": var.key}})
    return base
