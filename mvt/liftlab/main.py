import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import __version__
from .config import BASE_DIR, settings
from .db import Base, SessionLocal
from . import db as dbmod
from .models import User
from .security import hash_password
from .api import ai_routes, auth, experiments, public, results, sites

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("liftlab")


def init_db() -> None:
    Base.metadata.create_all(dbmod.engine)
    with SessionLocal() as db:
        if not db.query(User).first():
            password = settings.admin_password
            if not password:
                import secrets
                password = secrets.token_urlsafe(12)
                log.warning("Created admin %s with generated password: %s  (set LIFTLAB_ADMIN_PASSWORD to choose one)",
                            settings.admin_email, password)
            db.add(User(email=settings.admin_email.lower(), name="Admin", role="admin",
                        password_hash=hash_password(password)))
            db.commit()


def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app):
        init_db()
        yield

    app = FastAPI(title="LiftLab", version=__version__, docs_url="/api/docs", openapi_url="/api/openapi.json",
                  lifespan=lifespan)

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        resp = await call_next(request)
        if request.url.path.startswith(("/app", "/api")) or request.url.path == "/":
            resp.headers.setdefault("X-Frame-Options", "DENY")
            resp.headers.setdefault("X-Content-Type-Options", "nosniff")
            resp.headers.setdefault("Referrer-Policy", "same-origin")
        return resp

    for r in (auth.router, sites.router, experiments.router, results.router, ai_routes.router, public.router):
        app.include_router(r)

    app.mount("/app/static", StaticFiles(directory=BASE_DIR / "static" / "app"), name="app-static")
    demo_dir = BASE_DIR.parent / "demo"
    if settings.serve_demo and demo_dir.is_dir():
        # A fake "client website" for demos, served from the same origin.
        app.mount("/demo", StaticFiles(directory=demo_dir, html=True), name="demo")

    @app.get("/healthz")
    def health():
        return {"ok": True, "version": __version__}

    @app.get("/")
    @app.get("/app")
    @app.get("/app/{path:path}")
    def dashboard(path: str = ""):
        return FileResponse(BASE_DIR / "static" / "app" / "index.html", headers={"Cache-Control": "no-cache"})

    @app.exception_handler(ValueError)
    async def value_error(_: Request, exc: ValueError):
        return JSONResponse({"detail": str(exc)}, status_code=400)

    return app


app = create_app()
