import os

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Asset, User
from .security import hash_password, password_problem


def _date(key="data", label="Data"):
    return {"key": key, "label": label, "type": "date", "required": True, "sum": False}


def _num(key, label, total=True):
    return {"key": key, "label": label, "type": "number", "required": True, "sum": total}


def _mass(key, label, unit="g", convert_to="g"):
    return {
        "key": key, "label": label, "type": "mass", "required": True, "sum": True,
        "unit": unit, "convert_to": convert_to,
    }


# (nazwa, pola, wycena)
DEFAULT_ASSETS = [
    ("Złoto", [_date(), _mass("ilosc", "Ilość", unit="oz"), _num("cena_kupna", "Cena kupna", total=False)], "gold"),
    ("IKE", [_date(), _num("kwota", "Kwota wpłaty")], "manual"),
    ("Vienna Life", [_date(), _num("kwota", "Kwota wpłaty")], "manual"),
]


def seed_assets(db: Session, user: User) -> None:
    for pos, (name, fields, valuation) in enumerate(DEFAULT_ASSETS):
        db.add(Asset(user=user, name=name, position=pos, fields=fields, valuation=valuation))


def bootstrap(db: Session) -> None:
    """Przy pustej bazie tworzy pierwszego użytkownika z .env i domyślne zakładki."""
    if db.scalar(select(func.count()).select_from(User)):
        return
    username = os.environ.get("ADMIN_USERNAME", "admin").strip()
    password = os.environ.get("ADMIN_PASSWORD", "")
    problem = password_problem(password)
    if problem:
        raise RuntimeError(f"ADMIN_PASSWORD w .env jest nieprawidłowe: {problem}")
    user = User(username=username, password_hash=hash_password(password), is_admin=True)
    db.add(user)
    seed_assets(db, user)
    db.commit()
    print(f"[finfrog] Utworzono użytkownika '{username}' z domyślnymi zakładkami", flush=True)
