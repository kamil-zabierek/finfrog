from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from .. import schemas
from ..deps import DB, CurrentUser
from ..helpers import HTTP_422
from ..models import User
from ..security import DUMMY_HASH, create_token, hash_password, password_problem, verify_password

router = APIRouter(prefix="/api", tags=["auth"])


@router.get("/health")
def health():
    return {"status": "ok"}


@router.post("/auth/login", response_model=schemas.TokenOut)
def login(data: schemas.LoginIn, db: DB):
    user = db.scalar(select(User).where(User.username == data.username.strip()))
    ok = verify_password(data.password, user.password_hash if user else DUMMY_HASH)
    if user is None or not ok:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Nieprawidłowy login lub hasło")
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    return schemas.TokenOut(access_token=create_token(user))


@router.get("/auth/me", response_model=schemas.UserOut)
def me(user: CurrentUser):
    return schemas.UserOut(id=user.id, username=user.username, role=user.role, is_admin=user.is_admin)


@router.post("/auth/password", response_model=schemas.TokenOut)
def change_password(data: schemas.PasswordChangeIn, user: CurrentUser, db: DB):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Obecne hasło jest nieprawidłowe")
    problem = password_problem(data.new_password)
    if problem:
        raise HTTPException(HTTP_422, problem)
    user.password_hash = hash_password(data.new_password)
    user.token_version += 1  # wyloguj pozostałe sesje
    db.commit()
    return schemas.TokenOut(access_token=create_token(user))
