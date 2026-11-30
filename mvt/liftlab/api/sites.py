import secrets
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Event, Experiment, PickerSession, Site, User
from ..security import audit, current_user, require_role
from ..snippet import invalidate
from .common import get_site, iso, site_dict

router = APIRouter(prefix="/api", tags=["sites"])


def _clean_domains(domains: list[str]) -> list[str]:
    out = []
    for d in domains or []:
        d = d.strip().lower()
        if not d:
            continue
        if "://" in d:
            d = urlsplit(d).hostname or ""
        d = d.split("/")[0].split(":")[0]
        if d.startswith("www."):
            d = d[4:]
        if d and d not in out:
            out.append(d)
    return out


class SiteIn(BaseModel):
    name: str
    domains: list[str] = []
    settings: dict = {}


class SitePatch(BaseModel):
    name: str | None = None
    domains: list[str] | None = None
    settings: dict | None = None


@router.get("/sites")
def list_sites(_: User = Depends(current_user), db: Session = Depends(get_db)):
    counts = dict(db.query(Experiment.site_id, func.count(Experiment.id))
                  .filter(Experiment.status == "running").group_by(Experiment.site_id).all())
    return [site_dict(s, {"running_experiments": counts.get(s.id, 0)}) for s in db.query(Site).order_by(Site.id)]


@router.post("/sites")
def create_site(body: SiteIn, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    site = Site(name=body.name.strip() or "Untitled site", site_key=secrets.token_hex(8),
                domains=_clean_domains(body.domains), settings=body.settings or {}, active=False)
    db.add(site)
    db.flush()
    audit(db, user, "site.create", "site", site.id, name=site.name)
    db.commit()
    return site_dict(site)


@router.get("/sites/{site_id}")
def read_site(site_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    return site_dict(get_site(db, site_id))


@router.patch("/sites/{site_id}")
def update_site(site_id: int, body: SitePatch, user: User = Depends(require_role("editor")),
                db: Session = Depends(get_db)):
    site = get_site(db, site_id)
    if body.name is not None:
        site.name = body.name
    if body.domains is not None:
        site.domains = _clean_domains(body.domains)
    if body.settings is not None:
        merged = dict(site.settings or {})
        merged.update(body.settings)
        site.settings = merged
    audit(db, user, "site.update", "site", site.id)
    db.commit()
    invalidate(site.site_key)
    return site_dict(site)


@router.delete("/sites/{site_id}")
def delete_site(site_id: int, user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    site = get_site(db, site_id)
    key = site.site_key
    db.delete(site)
    audit(db, user, "site.delete", "site", site_id)
    db.commit()
    invalidate(key)
    return {"ok": True}


class ActivateIn(BaseModel):
    active: bool


@router.post("/sites/{site_id}/activate")
def activate_site(site_id: int, body: ActivateIn, user: User = Depends(require_role("editor")),
                  db: Session = Depends(get_db)):
    """The activation button: one click turns experimentation on/off for the whole site."""
    site = get_site(db, site_id)
    site.active = body.active
    audit(db, user, "site.activate" if body.active else "site.deactivate", "site", site.id)
    db.commit()
    invalidate(site.site_key)
    return site_dict(site)


@router.post("/sites/{site_id}/rotate-key")
def rotate_key(site_id: int, user: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    site = get_site(db, site_id)
    old = site.site_key
    site.site_key = secrets.token_hex(8)
    audit(db, user, "site.rotate_key", "site", site.id)
    db.commit()
    invalidate(old)
    return site_dict(site)


@router.get("/sites/{site_id}/install")
def install(site_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    site = get_site(db, site_id)
    src = f"{settings.public_url}/s/{site.site_key}.js"
    head = (f'<!-- LiftLab: place as high in <head> as possible, before analytics tags -->\n'
            f'<link rel="preconnect" href="{settings.public_url}">\n'
            f'<script src="{src}"></script>')
    gtm = ("<script>\n(function(){var s=document.createElement('script');"
           f"s.src='{src}';document.head.appendChild(s);}})();\n</script>")
    return {
        "snippet": head,
        "gtm": gtm,
        "gtm_note": ("Loading through Google Tag Manager is asynchronous, so visual tests may flicker. "
                     "Use the <head> snippet for anything above the fold."),
        "track_example": ("<script>\n  window.liftlab = window.liftlab || [];\n"
                          "  // custom goal\n  liftlab.push(['track', 'signup_completed']);\n"
                          "  // revenue goal (e.g. on the order confirmation page)\n"
                          "  liftlab.push(['revenue', 129.99, 'purchase']);\n"
                          "  // consent (only if 'require consent' is enabled)\n  liftlab.push(['consent', true]);\n"
                          "</script>"),
        "qa": {
            "debug": "Append ?ll_debug=1 to any page URL to log decisions in the console and show the debug badge.",
            "force": "Append ?ll_force=<experimentId>:<variationKey> to force a variation (not recorded as a new assignment).",
            "optout": "Append ?ll_optout=1 to permanently exclude your own browser.",
        },
    }


@router.get("/sites/{site_id}/verify")
def verify(site_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    """Installation check: has the snippet reported a pageview recently?"""
    site = get_site(db, site_id)
    last = db.query(Event).filter(Event.site_id == site.id).order_by(Event.id.desc()).first()
    return {"installed": bool(last), "last_event_at": iso(last.ts) if last else None,
            "last_url": last.url if last else None, "active": site.active}


# -------------------------------------------------------------- element picker --
class PickerIn(BaseModel):
    url: str


@router.post("/sites/{site_id}/picker")
def start_picker(site_id: int, body: PickerIn, _: User = Depends(require_role("editor")),
                 db: Session = Depends(get_db)):
    site = get_site(db, site_id)
    parts = urlsplit(body.url)
    if parts.scheme not in ("http", "https"):
        raise HTTPException(400, "Enter a full http(s) URL of a page where the snippet is installed")
    token = secrets.token_urlsafe(16)
    db.add(PickerSession(token=token, site_id=site.id, selections=[]))
    db.commit()
    open_url = body.url.split("#")[0] + "#ll_pick=" + token
    return {"token": token, "open_url": open_url}


@router.get("/picker/{token}")
def picker_state(token: str, _: User = Depends(current_user), db: Session = Depends(get_db)):
    ps = db.get(PickerSession, token)
    if not ps:
        raise HTTPException(404, "Picker session not found")
    return {"token": token, "selections": ps.selections or []}
