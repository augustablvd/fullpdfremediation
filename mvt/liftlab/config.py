import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, "") else default


class Settings:
    # Where the dashboard/API/snippet are served from, e.g. https://tests.example.com
    public_url: str = (_env("LIFTLAB_PUBLIC_URL", "http://localhost:8000") or "").rstrip("/")
    database_url: str = _env("LIFTLAB_DATABASE_URL", f"sqlite:///{BASE_DIR.parent / 'liftlab.db'}")
    # Signs dashboard session cookies. MUST be set in production so sessions survive restarts.
    secret_key: str = _env("LIFTLAB_SECRET_KEY") or secrets.token_hex(32)
    # Initial admin account, created on first boot if no users exist.
    admin_email: str = _env("LIFTLAB_ADMIN_EMAIL", "admin@localhost")
    admin_password: str | None = _env("LIFTLAB_ADMIN_PASSWORD")
    # Claude API (design-to-code + case studies). Credentials are resolved by the SDK
    # (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile).
    claude_model: str = _env("LIFTLAB_CLAUDE_MODEL", "claude-opus-5-5")
    # Snippet config cache (seconds) — how fast a pause/launch reaches visitors' browsers.
    snippet_cache_seconds: int = int(_env("LIFTLAB_SNIPPET_CACHE_SECONDS", "60"))
    # Bandit re-allocation interval (seconds)
    bandit_interval_seconds: int = int(_env("LIFTLAB_BANDIT_INTERVAL_SECONDS", "3600"))
    # Max upload size for design images (bytes)
    max_upload_bytes: int = int(_env("LIFTLAB_MAX_UPLOAD_BYTES", str(8 * 1024 * 1024)))
    # Set to "1" behind HTTPS so cookies are Secure.
    secure_cookies: bool = _env("LIFTLAB_SECURE_COOKIES", "0") == "1"
    # Max tracking requests per IP per minute (offices behind one NAT need headroom).
    rate_limit_per_minute: int = int(_env("LIFTLAB_RATE_LIMIT_PER_MIN", "600"))
    # Serve the demo client site at /demo (run_demo.py turns this on).
    serve_demo: bool = _env("LIFTLAB_SERVE_DEMO", "0") == "1"
    # Allow page snapshots from private network addresses (dev only).
    allow_private_fetch: bool = _env("LIFTLAB_ALLOW_PRIVATE_FETCH", "0") == "1"


settings = Settings()
