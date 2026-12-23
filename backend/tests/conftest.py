"""Wspólne fixtury testów API.

Zmienne środowiskowe muszą być ustawione przed importem aplikacji
(silnik bazy i klucz JWT są tworzone przy imporcie modułów).
"""

import os
import tempfile
from datetime import date
from decimal import Decimal

_tmp = tempfile.mkdtemp(prefix="finfrog-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["SECRET_KEY"] = "x" * 40
os.environ["ADMIN_USERNAME"] = "admin"
os.environ["ADMIN_PASSWORD"] = "admin-password"

import bcrypt  # noqa: E402
import pytest  # noqa: E402

# Szybsze hashowanie haseł w testach (domyślne 12 rund to ~0,25 s na hash)
_gensalt = bcrypt.gensalt
bcrypt.gensalt = lambda rounds=4, prefix=b"2b": _gensalt(rounds, prefix)

from fastapi.testclient import TestClient  # noqa: E402

from app import prices  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402
from app.security import hash_password  # noqa: E402

GOLD_PRICE = Decimal("400.50")


@pytest.fixture(autouse=True)
def fake_nbp(monkeypatch):
    """Bez sieci: kurs złota z NBP podmieniony na stały."""
    monkeypatch.setattr(prices, "_fetch_nbp", lambda: (date(2026, 12, 1), GOLD_PRICE))
    monkeypatch.setattr(prices, "_next_attempt", None)
    monkeypatch.setattr(prices, "_last_error", None)


@pytest.fixture
def client():
    """Czysta baza z adminem i domyślnymi zakładkami (bootstrap w lifespan)."""
    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        yield c


def login(client, username="admin", password="admin-password") -> dict:
    res = client.post("/api/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.fixture
def auth(client):
    return login(client)


@pytest.fixture
def guest(client):
    """Konto gościa przypięte do admina."""
    with SessionLocal() as db:
        admin = db.query(User).filter_by(username="admin").one()
        db.add(User(username="gosc", password_hash=hash_password("guest-password"), role="guest", owner_id=admin.id))
        db.commit()
    return login(client, "gosc", "guest-password")


@pytest.fixture
def other_owner(client):
    """Drugi właściciel – bez zakładek."""
    with SessionLocal() as db:
        db.add(User(username="inny", password_hash=hash_password("other-password")))
        db.commit()
    return login(client, "inny", "other-password")


def make_asset(client, auth, **body) -> dict:
    payload = {"name": "Test", "fields": []} | body
    res = client.post("/api/assets", json=payload, headers=auth)
    assert res.status_code == 201, res.text
    return res.json()
