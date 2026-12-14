#!/usr/bin/env python3
"""One-command LiftLab demo.

    python run_demo.py                     # http://localhost:8000
    python run_demo.py --port 9000
    python run_demo.py --public-url https://abc.trycloudflare.com   # share via a tunnel
    python run_demo.py --reset             # wipe demo data and start fresh

Starts the dashboard, seeds a demo site with simulated results, and serves a fake
client website at /demo/ that has the LiftLab snippet installed.
"""
import argparse
import os
import subprocess
import sys
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REQUIRED = ["fastapi", "uvicorn", "sqlalchemy", "multipart", "anthropic"]


def ensure_deps():
    missing = []
    for mod in REQUIRED:
        try:
            __import__(mod)
        except ImportError:
            missing.append(mod)
    if missing:
        print(f"Installing dependencies ({', '.join(missing)} missing)…")
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "-r", str(ROOT / "requirements.txt")])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--host", default="127.0.0.1", help="use 0.0.0.0 to allow other machines on your network")
    ap.add_argument("--public-url", help="URL visitors' browsers use to reach this server (tunnel/host URL)")
    ap.add_argument("--reset", action="store_true", help="delete the demo database first")
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    ensure_deps()
    db_path = ROOT / "demo.db"
    if args.reset:
        for suffix in ("", "-wal", "-shm"):
            Path(str(db_path) + suffix).unlink(missing_ok=True)

    public = (args.public_url or f"http://localhost:{args.port}").rstrip("/")
    os.environ.setdefault("LIFTLAB_DATABASE_URL", f"sqlite:///{db_path}")
    os.environ.setdefault("LIFTLAB_ADMIN_EMAIL", "admin@demo.local")
    os.environ.setdefault("LIFTLAB_ADMIN_PASSWORD", "liftlab-demo")
    os.environ.setdefault("LIFTLAB_SECRET_KEY", "demo-only-secret-change-me")
    os.environ["LIFTLAB_PUBLIC_URL"] = public
    os.environ["LIFTLAB_SERVE_DEMO"] = "1"
    os.environ.setdefault("LIFTLAB_ALLOW_PRIVATE_FETCH", "1")  # let Claude snapshot the local demo pages

    sys.path.insert(0, str(ROOT))
    from scripts.seed_demo import main as seed
    key = seed()

    email, password = os.environ["LIFTLAB_ADMIN_EMAIL"], os.environ["LIFTLAB_ADMIN_PASSWORD"]
    print(f"""
  ┌──────────────────────────────────────────────────────────────────
  │  LiftLab demo is running
  │
  │  Dashboard     {public}/            login {email} / {password}
  │  Client site   {public}/demo/                (homepage A/B/n test)
  │                {public}/demo/pricing.html    (multivariate test)
  │  Debug view    {public}/demo/?ll_debug=1
  │  Force a variation   {public}/demo/?ll_force=1:c
  │
  │  Site key: {key}.   Claude features need ANTHROPIC_API_KEY set.
  │  Each new browser (or private window) is a new visitor.  Ctrl+C to stop.
  └──────────────────────────────────────────────────────────────────
""")
    if not args.no_browser:
        try:
            webbrowser.open(f"{public}/demo/?ll_debug=1")
            webbrowser.open(f"{public}/")
        except Exception:
            pass

    import uvicorn
    uvicorn.run("liftlab.main:app", host=args.host, port=args.port, log_level="warning",
                proxy_headers=True, forwarded_allow_ips="*")


if __name__ == "__main__":
    main()
