from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from .. import ai
from ..analysis import analyze, click_report
from ..config import settings
from ..db import get_db
from ..models import AIGeneration, CaseStudy, User, Variation
from ..page_fetch import FetchError, clean_html, fetch_html
from ..security import audit, current_user, require_role
from ..snippet import invalidate
from .common import experiment_dict, get_experiment, iso, variation_dict

router = APIRouter(prefix="/api", tags=["ai"])


@router.post("/experiments/{exp_id}/ai/generate")
async def generate_variation(
    exp_id: int,
    instructions: str = Form(""),
    page_url: str = Form(""),
    page_html: str = Form(""),
    variation_id: int | None = Form(None),
    variation_name: str = Form(""),
    images: list[UploadFile] = File(default=[]),
    user: User = Depends(require_role("editor")),
    db: Session = Depends(get_db),
):
    """Upload a design mockup (and/or notes); Claude writes the variation code.

    The result is saved as an *unapproved* variation: it cannot go live until a
    person reviews the code (and ideally previews it) and approves it.
    """
    exp = get_experiment(db, exp_id)
    if exp.type == "mvt":
        raise HTTPException(400, "For MVT, generate code per factor level from an A/B draft, then paste it into levels")
    imgs = []
    for f in images[:6]:
        data = await f.read()
        if len(data) > settings.max_upload_bytes:
            raise HTTPException(413, f"{f.filename} is larger than {settings.max_upload_bytes // (1024 * 1024)} MB")
        if f.content_type not in ai.ALLOWED_IMAGE_TYPES:
            raise HTTPException(400, f"{f.filename}: upload PNG, JPEG, WebP or GIF")
        imgs.append((f.content_type, data))
    if not imgs and not instructions.strip():
        raise HTTPException(400, "Upload a design image or describe the change")

    notices: list[str] = []
    html = page_html.strip()
    target_url = page_url.strip() or next(
        (r["value"] for r in exp.url_rules or [] if str(r.get("value", "")).startswith("http")), "")
    if not html and target_url:
        try:
            html = await run_in_threadpool(fetch_html, target_url)
        except FetchError as e:
            notices.append(f"Couldn't snapshot {target_url}: {e}. Claude worked without the live HTML.")
    if html:
        html, n = clean_html(html)
        notices.extend(n)

    target = None
    if variation_id:
        target = db.get(Variation, variation_id)
        if not target or target.experiment_id != exp.id:
            raise HTTPException(404, "Variation not found")
        if target.is_control:
            raise HTTPException(400, "Don't put code on the control — it must stay the original experience")
    existing = {"css": target.css, "js": target.js, "changes": target.changes} if target else None

    try:
        out = await run_in_threadpool(
            ai.design_to_code, images=imgs, instructions=instructions, page_url=target_url, page_html=html,
            experiment_name=exp.name, hypothesis=exp.hypothesis, existing_code=existing)
    except ai.AIError as e:
        raise HTTPException(502, str(e))

    changes = [c for c in out.get("changes", []) if c.get("selector") and c.get("action")]
    if target is None:
        taken = {v.key for v in exp.variations}
        n = len(exp.variations)
        key = next(k for k in (f"ai_{i}" for i in range(n, n + 100)) if k not in taken)
        target = Variation(experiment_id=exp.id, key=key, name=variation_name or f"AI variation {n}",
                           weight=max((v.weight for v in exp.variations), default=50))
        db.add(target)
    target.css, target.js, target.changes = out.get("css", ""), out.get("js", ""), changes
    target.description = out.get("summary", "")
    target.ai_generated, target.approved = True, False
    db.flush()
    gen = AIGeneration(experiment_id=exp.id, variation_id=target.id, instructions=instructions, output=out,
                       notices=notices, model=settings.claude_model)
    db.add(gen)
    audit(db, user, "ai.generate", "variation", target.id, experiment=exp.id)
    db.commit()
    invalidate(exp.site.site_key)
    return {"variation": variation_dict(target), "generation_id": gen.id, "summary": out.get("summary"),
            "selectors_used": out.get("selectors_used", []), "suggested_goals": out.get("suggested_goals", []),
            "qa_checklist": out.get("qa_checklist", []), "risks": out.get("risks", []), "notices": notices}


@router.get("/experiments/{exp_id}/ai/generations")
def list_generations(exp_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(AIGeneration).filter_by(experiment_id=exp_id).order_by(AIGeneration.id.desc()).all()
    return [{"id": g.id, "variation_id": g.variation_id, "instructions": g.instructions, "output": g.output,
             "notices": g.notices, "model": g.model, "created_at": iso(g.created_at)} for g in rows]


@router.post("/experiments/{exp_id}/case-study")
async def generate_case_study(exp_id: int, user: User = Depends(require_role("editor")),
                              db: Session = Depends(get_db)):
    exp = get_experiment(db, exp_id)
    report = analyze(db, exp)
    if not report.get("total_visitors"):
        raise HTTPException(400, "No data collected yet — run the experiment first")
    meta = experiment_dict(exp)
    for v in meta["variations"]:  # code is noise for a business reader; keep the description
        v.pop("js", None)
        v.pop("css", None)
        v["changes_count"] = len(v.pop("changes", []) or [])
    clicks = click_report(db, exp)
    for c in clicks["variations"]:
        c.pop("points", None)
        c["top_elements"] = c["top_elements"][:10]
    payload = {"site": exp.site.name, "experiment": meta, "results": report, "click_tracking": clicks,
               "winner_variation_id": exp.winner_variation_id}
    try:
        md = await run_in_threadpool(ai.case_study, payload)
    except ai.AIError as e:
        raise HTTPException(502, str(e))
    cs = CaseStudy(experiment_id=exp.id, markdown=md, model=settings.claude_model)
    db.add(cs)
    audit(db, user, "ai.case_study", "experiment", exp.id)
    db.commit()
    return {"id": cs.id, "markdown": md, "created_at": iso(cs.created_at), "model": cs.model}


@router.get("/experiments/{exp_id}/case-studies")
def list_case_studies(exp_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(CaseStudy).filter_by(experiment_id=exp_id).order_by(CaseStudy.id.desc()).all()
    return [{"id": c.id, "markdown": c.markdown, "model": c.model, "created_at": iso(c.created_at)} for c in rows]
