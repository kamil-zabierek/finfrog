"""Komendy `python -m app.cli` – na tej samej bazie testowej co API."""

import sys

import pytest

from app import cli
from app.db import SessionLocal
from app.models import Asset, BudgetMonth, Record, User
from app.security import verify_password
from conftest import make_asset


@pytest.fixture
def run(client, monkeypatch, capsys):
    """Uruchamia CLI; zwraca (kod wyjścia lub komunikat sys.exit, wypisany tekst)."""

    def _run(*argv, password="nowe-haslo-123", repeat=None):
        answers = iter([password, repeat if repeat is not None else password])
        monkeypatch.setattr(cli.getpass, "getpass", lambda _prompt="": next(answers))
        monkeypatch.setattr(sys, "argv", ["app.cli", *argv])
        exit_value = None
        try:
            cli.main()
        except SystemExit as e:
            exit_value = e.code
        return exit_value, capsys.readouterr().out

    return _run


def _user(name):
    with SessionLocal() as db:
        return db.query(User).filter_by(username=name).one_or_none()


def test_create_user_with_default_assets(run):
    code, out = run("create-user", "jan")
    assert code is None and "Utworzono użytkownika 'jan'" in out
    user = _user("jan")
    assert user.role == "owner" and verify_password("nowe-haslo-123", user.password_hash)
    with SessionLocal() as db:
        assert db.query(Asset).filter_by(user_id=user.id).count() == 3
    assert run("create-user", "jan")[0] == "Użytkownik 'jan' już istnieje"
    assert not user.is_admin


def test_create_admin(run):
    code, out = run("create-user", "ewa", "--admin")
    assert code is None and "Utworzono administratora 'ewa'" in out
    assert _user("ewa").is_admin


def test_password_checks(run):
    assert run("create-user", "jan", repeat="inne-haslo-123")[0] == "Hasła się różnią"
    assert "co najmniej" in run("create-user", "jan", password="krotkie")[0]
    assert _user("jan") is None


def test_set_password(run):
    before = _user("admin").token_version
    code, out = run("set-password", "admin")
    assert code is None and "Hasło zmienione." in out
    user = _user("admin")
    assert user.token_version == before + 1 and verify_password("nowe-haslo-123", user.password_hash)
    assert run("set-password", "nie-ma")[0] == "Brak użytkownika 'nie-ma'"


def test_create_guest_and_list(run):
    code, out = run("create-guest", "gosc@example.com", "--owner", "admin")
    assert code is None and "Utworzono gościa 'gosc@example.com'" in out
    guest = _user("gosc@example.com")
    assert guest.role == "guest" and guest.owner_id == _user("admin").id
    assert run("create-guest", "gosc@example.com")[0] == "Użytkownik 'gosc@example.com' już istnieje"
    assert run("create-guest", "x", "--owner", "gosc@example.com")[0] == "Brak właściciela 'gosc@example.com'"

    code, out = run("list-users")
    assert code is None
    assert "admin" in out and "gosc@example.com" in out and "(gość konta admin)" in out


def test_list_and_unlock_confirmed(run, client, auth):
    num = {"key": "kwota", "label": "Kwota", "type": "number"}
    a = make_asset(client, auth, name="Lokata", fields=[num])
    r = client.post(f"/api/assets/{a['id']}/records", json={"values": {"kwota": "5"}}, headers=auth).json()
    b = make_asset(client, auth, name="Budżet", valuation="budget")
    m = client.post(f"/api/assets/{b['id']}/budget/months", json={"month": "2026-03"}, headers=auth).json()
    month_id = m["months"][0]["id"]

    assert "Brak zatwierdzonych rekordów." in run("list-confirmed")[1]
    client.post(f"/api/assets/{a['id']}/records/{r['id']}/confirm", headers=auth)
    client.post(f"/api/assets/{b['id']}/budget/months/{month_id}/confirm", headers=auth)
    out = run("list-confirmed")[1]
    assert "[Lokata]  kwota=5" in out and "[Budżet]  3.2026" in out

    assert run("unlock-record", str(r["id"])) == (None, f"Rekord {r['id']} odblokowany.\n")
    assert run("unlock-record", str(r["id"]))[0] == f"Rekord {r['id']} nie jest zatwierdzony"
    assert run("unlock-record", "9999")[0] == "Brak rekordu 9999"
    assert run("unlock-month", str(month_id)) == (None, "Miesiąc 2026-03 odblokowany.\n")
    assert run("unlock-month", str(month_id))[0] == "Miesiąc 2026-03 nie jest zatwierdzony"
    assert run("unlock-month", "9999")[0] == "Brak miesiąca o numerze 9999"
    with SessionLocal() as db:
        assert db.get(Record, r["id"]).confirmed_at is None
        assert db.get(BudgetMonth, month_id).confirmed_at is None
