import os
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .db import get_db
from .models import User

SECRET_KEY = os.environ.get("SECRET_KEY", "")
if len(SECRET_KEY) < 32:
    raise RuntimeError("Ustaw SECRET_KEY (min. 32 znaki) w pliku .env")

ALGORITHM = "HS256"
TOKEN_TTL_MINUTES = int(os.environ.get("TOKEN_TTL_MINUTES", "720"))

MIN_PASSWORD_LEN = 8
MAX_PASSWORD_BYTES = 72  # limit bcrypt


def password_problem(password: str) -> str | None:
    if len(password) < MIN_PASSWORD_LEN:
        return f"Hasło musi mieć co najmniej {MIN_PASSWORD_LEN} znaków"
    if len(password.encode()) > MAX_PASSWORD_BYTES:
        return f"Hasło może mieć najwyżej {MAX_PASSWORD_BYTES} bajtów"
    return None


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), password_hash.encode())
    except ValueError:
        return False


# Używany, gdy użytkownik nie istnieje – żeby czas odpowiedzi nie zdradzał loginów
DUMMY_HASH = hash_password("dummy-password-for-timing")


def create_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "ver": user.token_version,
        "iat": now,
        "exp": now + timedelta(minutes=TOKEN_TTL_MINUTES),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


_bearer = HTTPBearer(auto_error=False)


def get_current_user(
    cred: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Sesja wygasła – zaloguj się ponownie",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if cred is None:
        raise unauthorized
    try:
        payload = jwt.decode(cred.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload["sub"])
        version = int(payload.get("ver", -1))
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        raise unauthorized
    user = db.get(User, user_id)
    if user is None or user.token_version != version:
        raise unauthorized
    return user


def get_owner_user(user: User = Depends(get_current_user)) -> User:
    """Dostęp do danych i ich zmian – tylko konto właściciela (gość widzi wyłącznie udostępnione sekcje)."""
    if user.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Konto gościa ma dostęp tylko do zakładki „Udostępnione”")
    return user


def get_admin_user(user: User = Depends(get_owner_user)) -> User:
    """Zarządzanie kontami – tylko administrator."""
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tylko administrator może zarządzać użytkownikami")
    return user
