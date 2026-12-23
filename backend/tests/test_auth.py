from conftest import login


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_login_and_me(client, auth):
    me = client.get("/api/auth/me", headers=auth).json()
    assert me["username"] == "admin" and me["role"] == "owner"


def test_login_wrong_password(client):
    res = client.post("/api/auth/login", json={"username": "admin", "password": "zle-haslo"})
    assert res.status_code == 401
    res = client.post("/api/auth/login", json={"username": "nie-ma", "password": "zle-haslo"})
    assert res.status_code == 401


def test_requires_token(client):
    assert client.get("/api/assets").status_code == 401
    assert client.get("/api/assets", headers={"Authorization": "Bearer xyz"}).status_code == 401


def test_change_password_invalidates_old_token(client, auth):
    res = client.post(
        "/api/auth/password",
        json={"current_password": "zle", "new_password": "nowe-haslo-123"},
        headers=auth,
    )
    assert res.status_code == 400
    res = client.post(
        "/api/auth/password",
        json={"current_password": "admin-password", "new_password": "krotkie"},
        headers=auth,
    )
    assert res.status_code == 422

    res = client.post(
        "/api/auth/password",
        json={"current_password": "admin-password", "new_password": "nowe-haslo-123"},
        headers=auth,
    )
    assert res.status_code == 200
    new = {"Authorization": f"Bearer {res.json()['access_token']}"}
    assert client.get("/api/auth/me", headers=auth).status_code == 401
    assert client.get("/api/auth/me", headers=new).status_code == 200
    login(client, "admin", "nowe-haslo-123")


def test_guest_only_shared(client, auth, guest):
    assert client.get("/api/auth/me", headers=guest).json()["role"] == "guest"
    assert client.get("/api/assets", headers=guest).status_code == 403
    assert client.get("/api/users", headers=guest).status_code == 403
    assert client.get("/api/shared", headers=guest).status_code == 200


def test_users_list(client, auth, guest):
    users = client.get("/api/users", headers=auth).json()
    assert [(u["username"], u["role"]) for u in users] == [("admin", "owner"), ("gosc", "guest")]
    assert users[0]["last_login_at"] is not None
