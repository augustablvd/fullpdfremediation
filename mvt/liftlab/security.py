import base64
import hashlib
import hmac
import secrets
import time

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import ApiKey, AuditLog, User, utcnow

SESSION_COOKIE = "ll_session"
SESSION_TTL = 14 * 24 * 3600
ROLE_RANK = {"viewer": 0, "editor": 1, "admin": 2}


# ---------------------------------------------------------------- passwords --
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(dk).decode()


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, salt_b64, dk_b64 = stored.split("$")
        if algo != "scrypt":
            return False
        dk = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt_b64), n=2 ** 14, r=8, p=1, dklen=32)
        return hmac.compare_digest(dk, base64.b64decode(dk_b64))
    except Exception:
        return False


# ----------------------------------------------------------------- sessions --
def _sign(payload: str) -> str:
    return hmac.new(settings.secret_key.encode(), payload.encode(), hashlib.sha256).hexdigest()


def make_session_token(user_id: int) -> str:
    payload = f"{user_id}:{int(time.time()) + SESSION_TTL}"
    return base64.urlsafe_b64encode(payload.encode()).decode() + "." + _sign(payload)


def read_session_token(token: str) -> int | None:
    try:
        b64, sig = token.rsplit(".", 1)
        payload = base64.urlsafe_b64decode(b64.encode()).decode()
        if not hmac.compare_digest(sig, _sign(payload)):
            return None
        user_id, exp = payload.split(":")
        if int(exp) < time.time():
            return None
        return int(user_id)
    except Exception:
        return None


# ----------------------------------------------------------------- API keys --
def new_api_key() -> tuple[str, str, str]:
    raw = "ll_" + secrets.token_urlsafe(32)
    return raw, raw[:10], hashlib.sha256(raw.encode()).hexdigest()


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        raw = auth[7:].strip()
        key = db.query(ApiKey).filter_by(key_hash=hashlib.sha256(raw.encode()).hexdigest()).first()
        if not key:
            raise HTTPException(401, "Invalid API key")
        key.last_used_at = utcnow()
        db.commit()
        user = db.get(User, key.user_id)
        if not user:
            raise HTTPException(401, "Invalid API key")
        request.state.via_api_key = True
        return user
    token = request.cookies.get(SESSION_COOKIE)
    user_id = read_session_token(token) if token else None
    user = db.get(User, user_id) if user_id else None
    if not user:
        raise HTTPException(401, "Not authenticated")
    # CSRF defence for cookie-authenticated writes: require a custom header,
    # which cross-site forms cannot send without a CORS preflight.
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-liftlab") != "1":
        raise HTTPException(403, "Missing X-LiftLab header")
    return user


def require_role(role: str):
    def dep(user: User = Depends(current_user)) -> User:
        if ROLE_RANK.get(user.role, -1) < ROLE_RANK[role]:
            raise HTTPException(403, f"Requires {role} role")
        return user
    return dep


def audit(db: Session, user: User | None, action: str, entity: str, entity_id: int | None, **details) -> None:
    db.add(AuditLog(user_id=user.id if user else None, action=action, entity=entity,
                    entity_id=entity_id, details=details))
