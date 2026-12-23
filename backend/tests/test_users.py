"""Zarządzanie kontami przez administratora."""

from conftest import login

from app.db import SessionLocal
from app.models import Asset, User


def _users(client, auth):
    return {u["username"]: u for u in client.get("/api/users", headers=auth).json()}


def _create(client, auth, **body):
    return client.post("/api/users", json={"password": "haslo-12345"} | body, headers=auth)


def test_bootstrap_admin(client, auth):
    me = client.get("/api/auth/me", headers=auth).json()
    assert me["is_admin"] is True


def test_admin_sees_all_users(client, auth, guest, other_owner):
    users = _users(client, auth)
    assert set(users) == {"admin", "gosc", "inny"}
    assert users["gosc"]["owner_username"] == "admin"
    assert users["inny"]["is_admin"] is False
    # zwykły właściciel widzi tylko siebie
    assert [u["username"] for u in client.get("/api/users", headers=other_owner).json()] == ["inny"]


def test_create_owner_with_default_assets(client, auth):
    res = _create(client, auth, username="  jan ", role="owner")
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["username"] == "jan" and body["role"] == "owner" and body["is_admin"] is False
    with SessionLocal() as db:
        assert db.query(Asset).filter_by(user_id=body["id"]).count() > 0
    jan = login(client, "jan", "haslo-12345")
    assert client.get("/api/assets", headers=jan).status_code == 200


def test_create_guest(client, auth):
    admin_id = _users(client, auth)["admin"]["id"]
    res = _create(client, auth, username="ola", role="guest", owner_id=admin_id, is_admin=True)
    assert res.status_code == 201, res.text
    assert res.json()["owner_username"] == "admin"
    assert res.json()["is_admin"] is False  # gość nie może być administratorem
    ola = login(client, "ola", "haslo-12345")
    assert client.get("/api/shared", headers=ola).status_code == 200


def test_create_validation(client, auth, guest):
    assert _create(client, auth, username="admin").status_code == 409
    assert _create(client, auth, username="   ").status_code == 422
    assert _create(client, auth, username="x" * 65).status_code == 422
    assert _create(client, auth, username="jan", password="krotkie").status_code == 422
    assert _create(client, auth, username="jan", role="guest").status_code == 422
    gosc_id = _users(client, auth)["gosc"]["id"]
    assert _create(client, auth, username="jan", role="guest", owner_id=gosc_id).status_code == 422
    assert _create(client, auth, username="jan", role="superuser").status_code == 422


def test_only_admin_manages(client, auth, guest, other_owner):
    for headers in (guest, other_owner):
        assert _create(client, headers, username="jan").status_code == 403
        assert client.delete("/api/users/1", headers=headers).status_code == 403
        assert client.patch("/api/users/1", json={"is_admin": False}, headers=headers).status_code == 403
        assert client.put("/api/users/1/password", json={"password": "haslo-12345"}, headers=headers).status_code == 403


def test_reset_password_logs_out(client, auth, other_owner):
    inny_id = _users(client, auth)["inny"]["id"]
    res = client.put(f"/api/users/{inny_id}/password", json={"password": "krotkie"}, headers=auth)
    assert res.status_code == 422
    res = client.put(f"/api/users/{inny_id}/password", json={"password": "nowe-haslo-123"}, headers=auth)
    assert res.status_code == 204
    assert client.get("/api/auth/me", headers=other_owner).status_code == 401
    login(client, "inny", "nowe-haslo-123")
    # własne hasło – tylko przez zmianę z podaniem obecnego
    admin_id = _users(client, auth)["admin"]["id"]
    res = client.put(f"/api/users/{admin_id}/password", json={"password": "nowe-haslo-123"}, headers=auth)
    assert res.status_code == 400
    assert client.put("/api/users/999/password", json={"password": "nowe-haslo-123"}, headers=auth).status_code == 404


def test_toggle_admin(client, auth, guest, other_owner):
    users = _users(client, auth)
    res = client.patch(f"/api/users/{users['inny']['id']}", json={"is_admin": True}, headers=auth)
    assert res.status_code == 200 and res.json()["is_admin"] is True
    assert len(client.get("/api/users", headers=other_owner).json()) == 3
    assert client.patch(f"/api/users/{users['gosc']['id']}", json={"is_admin": True}, headers=auth).status_code == 422
    assert client.patch(f"/api/users/{users['admin']['id']}", json={"is_admin": False}, headers=auth).status_code == 400


def test_delete_owner_removes_data_and_guests(client, auth):
    jan = _create(client, auth, username="jan", role="owner").json()
    _create(client, auth, username="ola", role="guest", owner_id=jan["id"])
    assert client.delete(f"/api/users/{jan['id']}", headers=auth).status_code == 204
    assert set(_users(client, auth)) == {"admin"}
    with SessionLocal() as db:
        assert db.query(Asset).filter_by(user_id=jan["id"]).count() == 0
        assert db.query(User).count() == 1
    admin_id = _users(client, auth)["admin"]["id"]
    assert client.delete(f"/api/users/{admin_id}", headers=auth).status_code == 400
    assert client.delete("/api/users/999", headers=auth).status_code == 404
