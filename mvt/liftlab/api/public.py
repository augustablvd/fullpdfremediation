"""Endpoints hit by visitors' browsers on client sites (no auth, CORS-open)."""
import json
import re
import threading
import time
from collections import defaultdict, deque
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session, selectinload

from ..config import BASE_DIR, settings
from ..db import get_db, insert_ignore, upsert_increment
from ..models import Assignment, Conversion, Event, Experiment, PickerSession, Site, utcnow
from ..snippet import build_config, build_preview_config, render_bundle

router = APIRouter(tags=["public"])

CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400"}
BOT_RE = re.compile(r"bot|crawl|spider|slurp|bingpreview|headless|lighthouse|pingdom|gtmetrix|phantom|selenium|"
                    r"puppeteer|playwright|facebookexternalhit|embedly|whatsapp|preview", re.I)
COUNTRY_HEADERS = ("cf-ipcountry", "cloudfront-viewer-country", "x-vercel-ip-country", "x-country-code",
                   "x-appengine-country", "fastly-geo-country")
MAX_BODY = 64 * 1024
_VID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


class RateLimiter:
    """Per-IP sliding window — protects the ingestion endpoint from floods."""

    def __init__(self, limit: int, window: float):
        self.limit, self.window = limit, window
        self.hits: dict[str, deque] = defaultdict(deque)
        self.lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self.lock:
            q = self.hits[key]
            while q and now - q[0] > self.window:
                q.popleft()
            if len(q) >= self.limit:
                return False
            q.append(now)
            if len(self.hits) > 50_000:
                self.hits.clear()
            return True


limiter = RateLimiter(limit=settings.rate_limit_per_minute, window=60)


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "")


def _country(request: Request) -> str:
    for h in COUNTRY_HEADERS:
        v = request.headers.get(h)
        if v and len(v) <= 3:
            return v.upper()
    return ""


def _host_allowed(site: Site, request: Request) -> bool:
    if not site.domains:
        return True
    origin = request.headers.get("origin") or request.headers.get("referer") or ""
    host = (urlsplit(origin).hostname or "").lower()
    if not host:
        return True  # sendBeacon from some browsers omits Origin; allow, data is still bot/rate filtered
    return any(host == d or host.endswith("." + d) for d in site.domains)


@router.options("/t/{site_key}")
@router.options("/p/{token}")
def preflight():
    return Response(status_code=204, headers=CORS)


@router.get("/s/picker.js")
def picker_js():
    src = (BASE_DIR / "static" / "snippet" / "picker.js").read_text()
    return Response(src, media_type="application/javascript", headers={"Cache-Control": "no-store", **CORS})


@router.get("/s/{site_key}.js")
def snippet(site_key: str, request: Request, preview: str | None = None, db: Session = Depends(get_db)):
    site = db.query(Site).filter_by(site_key=site_key).first()
    if not site:
        return Response("/* LiftLab: unknown site key */", media_type="application/javascript", status_code=404)
    if preview:
        cfg = build_preview_config(db, site, preview)
        if cfg is None:
            return Response("console.warn('[LiftLab] preview link expired or invalid');",
                            media_type="application/javascript", headers={"Cache-Control": "no-store"})
        cache = "no-store"
    else:
        cfg = build_config(db, site)
        cache = f"private, max-age={settings.snippet_cache_seconds}"
    country = _country(request)
    if country:
        cfg = {**cfg, "country": country}
    return Response(render_bundle(cfg), media_type="application/javascript",
                    headers={"Cache-Control": cache, "X-Content-Type-Options": "nosniff", **CORS})


@router.post("/t/{site_key}")
async def track(site_key: str, request: Request, db: Session = Depends(get_db)):
    body = await request.body()
    if len(body) > MAX_BODY:
        raise HTTPException(413, "Payload too large")
    if not limiter.allow(_client_ip(request)):
        return PlainTextResponse("rate limited", status_code=429, headers=CORS)
    ua = request.headers.get("user-agent", "")
    if BOT_RE.search(ua):
        return Response(status_code=204, headers=CORS)
    try:
        payload = json.loads(body or b"{}")
    except ValueError:
        raise HTTPException(400, "Invalid JSON")
    site = db.query(Site).filter_by(site_key=site_key).first()
    if not site or not site.active or not _host_allowed(site, request):
        return Response(status_code=204, headers=CORS)
    vid = str(payload.get("vid", ""))
    if not _VID.match(vid):
        raise HTTPException(400, "Invalid visitor id")
    qa = bool(payload.get("qa"))
    ingest(db, site, payload, country=_country(request), qa=qa)
    return Response(status_code=204, headers=CORS)


def _ref_host(ref: str) -> str:
    return (urlsplit(ref).hostname or "")[:128] if ref else ""


def ingest(db: Session, site: Site, payload: dict, country: str = "", qa: bool = False) -> dict:
    """Validate and store a batch from the snippet. Returns counts (useful for tests)."""
    vid = str(payload["vid"])
    sid = str(payload.get("sid", ""))[:64]
    device = str(payload.get("device", ""))[:16]
    browser = str(payload.get("browser", ""))[:32]
    referrer = str(payload.get("ref", ""))[:1000]
    is_new = bool(payload.get("isNew", True))
    events = payload.get("events") or []
    if not isinstance(events, list):
        return {"stored": 0}

    exp_ids = {int(e["e"]) for e in events if isinstance(e, dict) and str(e.get("e", "")).isdigit()}
    exps = {}
    if exp_ids:
        rows = (db.query(Experiment).options(selectinload(Experiment.variations), selectinload(Experiment.goals))
                .filter(Experiment.id.in_(exp_ids), Experiment.site_id == site.id).all())
        exps = {e.id: e for e in rows}
    assigned_cache: dict[int, int | None] = {}
    counts = defaultdict(int)

    def assignment_for(exp_id: int):
        if exp_id not in assigned_cache:
            a = db.query(Assignment.variation_id).filter_by(experiment_id=exp_id, visitor_id=vid).first()
            assigned_cache[exp_id] = a[0] if a else None
        return assigned_cache[exp_id]

    now = utcnow()
    for ev in events[:50]:
        if not isinstance(ev, dict):
            continue
        etype = ev.get("type")
        url = str(ev.get("url", ""))[:2000]
        exp = exps.get(int(ev["e"])) if str(ev.get("e", "")).isdigit() else None
        row = dict(site_id=site.id, ts=now, type=str(etype)[:24], visitor_id=vid, session_id=sid, url=url,
                   device=device, browser=browser, country=country, referrer=referrer, props={})
        if qa:
            row["props"]["qa"] = True

        if etype == "exposure":
            if not exp:
                continue
            var_id = int(ev.get("v", 0)) if str(ev.get("v", "")).isdigit() else 0
            if var_id not in {v.id for v in exp.variations}:
                continue
            row.update(experiment_id=exp.id, variation_id=var_id)
            if exp.status == "running" and not qa:
                inserted = insert_ignore(db, Assignment, dict(
                    experiment_id=exp.id, variation_id=var_id, visitor_id=vid, first_seen=now, device=device,
                    browser=browser, country=country, source=_ref_host(referrer), is_new=is_new),
                    ["experiment_id", "visitor_id"])
                if inserted:
                    assigned_cache[exp.id] = var_id
                    counts["assignments"] += 1
        elif etype == "goal":
            if not exp:
                continue
            goal_id = int(ev.get("g", 0)) if str(ev.get("g", "")).isdigit() else 0
            goal = next((g for g in exp.goals if g.id == goal_id), None)
            if not goal:
                continue
            value = _num(ev.get("value"))
            row.update(experiment_id=exp.id, goal_id=goal.id, value=value, selector=str(ev.get("sel", ""))[:500])
            # Attribution uses the server-side assignment, never the client's claim,
            # and only counts visitors who were exposed before converting.
            var_id = assignment_for(exp.id)
            row["variation_id"] = var_id
            if var_id and exp.status == "running" and not qa:
                upsert_increment(db, Conversion, dict(
                    experiment_id=exp.id, variation_id=var_id, goal_id=goal.id, visitor_id=vid, first_at=now,
                    count=1, revenue=value or 0.0), ["experiment_id", "goal_id", "visitor_id"], ["count", "revenue"])
                counts["conversions"] += 1
        elif etype in ("click", "pageview", "custom"):
            exps_map = ev.get("exps") if isinstance(ev.get("exps"), dict) else {}
            row["props"].update({"exps": {str(k): v for k, v in list(exps_map.items())[:50]}})
            if etype == "click":
                row.update(selector=str(ev.get("sel", ""))[:500], element_text=str(ev.get("text", ""))[:255],
                           x=_num(ev.get("x")), y=_num(ev.get("y")))
            elif etype == "custom":
                row.update(selector=str(ev.get("name", ""))[:500], value=_num(ev.get("value")))
                if isinstance(ev.get("props"), dict):
                    row["props"]["data"] = {str(k)[:64]: v for k, v in list(ev["props"].items())[:30]
                                            if isinstance(v, (str, int, float, bool)) or v is None}
            else:
                row["props"]["title"] = str(ev.get("title", ""))[:255]
        else:
            continue
        db.add(Event(**row))
        counts["stored"] += 1
    db.commit()
    return dict(counts)


def _num(v):
    try:
        f = float(v)
        return f if f == f and abs(f) < 1e12 else None
    except (TypeError, ValueError):
        return None


@router.post("/p/{token}")
async def picker_select(token: str, request: Request, db: Session = Depends(get_db)):
    ps = db.get(PickerSession, token)
    if not ps or (utcnow() - ps.created_at).total_seconds() > 3 * 3600:
        return Response(status_code=404, headers=CORS)
    try:
        item = json.loads((await request.body())[:8192] or b"{}")
    except ValueError:
        return Response(status_code=400, headers=CORS)
    sel = {"selector": str(item.get("selector", ""))[:500], "text": str(item.get("text", ""))[:120],
           "tag": str(item.get("tag", ""))[:20], "url": str(item.get("url", ""))[:1000]}
    if sel["selector"] and len(ps.selections or []) < 100:
        ps.selections = (ps.selections or []) + [sel]
        db.commit()
    return Response(status_code=204, headers=CORS)
