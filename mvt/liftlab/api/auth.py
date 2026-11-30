from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import ApiKey, AuditLog, User
from ..security import (SESSION_COOKIE, SESSION_TTL, audit, current_user, hash_password, make_session_token,
                        new_api_key, require_role, verify_password)
from .common import iso

router = APIRouter(prefix="/api", tags=["auth"])


class LoginIn(BaseModel):
    email: str
    password: str


@router.post("/auth/login")
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Invalid email or password")
    response.set_cookie(SESSION_COOKIE, make_session_token(user.id), max_age=SESSION_TTL, httponly=True,
                        samesite="lax", secure=settings.secure_cookies)
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role}


@router.post("/auth/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE)
    return {"ok": True}


@router.get("/auth/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role}


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


@router.post("/auth/password")
def change_password(body: PasswordIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Current password is wrong")
    if len(body.new_password) < 10:
        raise HTTPException(400, "Use at least 10 characters")
    user.password_hash = hash_password(body.new_password)
    audit(db, user, "password.change", "user", user.id)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------- users --
class UserIn(BaseModel):
    email: str
    name: str = ""
    password: str
    role: str = "editor"


@router.get("/users")
def list_users(_: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    return [{"id": u.id, "email": u.email, "name": u.name, "role": u.role, "created_at": iso(u.created_at)}
            for u in db.query(User).order_by(User.id)]


@router.post("/users")
def create_user(body: UserIn, admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    if body.role not in ("admin", "editor", "viewer"):
        raise HTTPException(400, "Invalid role")
    if len(body.password) < 10:
        raise HTTPException(400, "Password must be at least 10 characters")
    email = body.email.strip().lower()
    if db.query(User).filter_by(email=email).first():
        raise HTTPException(409, "User exists")
    u = User(email=email, name=body.name, role=body.role, password_hash=hash_password(body.password))
    db.add(u)
    db.flush()
    audit(db, admin, "user.create", "user", u.id, email=email, role=body.role)
    db.commit()
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role}


@router.delete("/users/{user_id}")
def delete_user(user_id: int, admin: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    if user_id == admin.id:
        raise HTTPException(400, "You cannot delete yourself")
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "Not found")
    db.delete(u)
    audit(db, admin, "user.delete", "user", user_id)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- API keys --
class KeyIn(BaseModel):
    name: str


@router.get("/keys")
def list_keys(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": k.id, "name": k.name, "prefix": k.prefix, "created_at": iso(k.created_at),
             "last_used_at": iso(k.last_used_at)} for k in db.query(ApiKey).filter_by(user_id=user.id)]


@router.post("/keys")
def create_key(body: KeyIn, user: User = Depends(require_role("editor")), db: Session = Depends(get_db)):
    raw, prefix, digest = new_api_key()
    k = ApiKey(user_id=user.id, name=body.name, prefix=prefix, key_hash=digest)
    db.add(k)
    db.flush()
    audit(db, user, "apikey.create", "api_key", k.id, name=body.name)
    db.commit()
    return {"id": k.id, "name": k.name, "prefix": prefix, "key": raw,
            "note": "Store this key now — it will not be shown again."}


@router.delete("/keys/{key_id}")
def delete_key(key_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    k = db.get(ApiKey, key_id)
    if not k or k.user_id != user.id:
        raise HTTPException(404, "Not found")
    db.delete(k)
    audit(db, user, "apikey.delete", "api_key", key_id)
    db.commit()
    return {"ok": True}


@router.get("/audit")
def audit_log(limit: int = 200, _: User = Depends(require_role("admin")), db: Session = Depends(get_db)):
    rows = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(min(limit, 1000)).all()
    emails = {u.id: u.email for u in db.query(User)}
    return [{"id": r.id, "ts": iso(r.ts), "user": emails.get(r.user_id, "system"), "action": r.action,
             "entity": r.entity, "entity_id": r.entity_id, "details": r.details} for r in rows]
