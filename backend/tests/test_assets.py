from conftest import make_asset

DATE = {"key": "data", "label": "Data", "type": "date"}
NUM = {"key": "kwota", "label": "Kwota", "type": "number", "sum": True}


def test_seeded_assets(client, auth):
    assets = client.get("/api/assets", headers=auth).json()
    assert [a["name"] for a in assets] == ["Złoto", "IKE", "Vienna Life"]
    assert [a["position"] for a in assets] == [0, 1, 2]
    assert assets[0]["valuation"] == "gold"


def test_create_asset(client, auth):
    a = make_asset(client, auth, name="  Obligacje ", fields=[DATE, NUM], category="  Oszczędności ")
    assert a["name"] == "Obligacje"
    assert a["position"] == 3
    assert a["category"] == "Oszczędności"
    assert a["info_sections"] == []
    assert a["fields"][1]["sum"] is True


def test_field_defaults(client, auth):
    a = make_asset(
        client,
        auth,
        fields=[
            {"key": "masa", "label": "Masa", "type": "mass"},
            {"key": "suma", "label": "Suma", "type": "total", "required": True},
            {"key": "opis", "label": "Opis", "type": "text", "unit": "kg"},
        ],
    )
    mass, total, text = a["fields"]
    assert (mass["unit"], mass["convert_to"]) == ("g", "g")
    assert total["required"] is False
    assert text["unit"] is None


def test_duplicate_field_keys(client, auth):
    res = client.post("/api/assets", json={"name": "X", "fields": [NUM, NUM]}, headers=auth)
    assert res.status_code == 422


def test_mortgage_settings_validated(client, auth):
    res = client.post(
        "/api/assets",
        json={"name": "Kredyt", "valuation": "mortgage", "settings": {"amount": "abc"}},
        headers=auth,
    )
    assert res.status_code == 422
    a = make_asset(client, auth, valuation="mortgage", settings={"amount": "300000"})
    assert a["settings"] == {"amount": "300000", "capital_key": "rata", "interest_key": "odsetki"}


def test_update_asset_partial_fields(client, auth):
    a = make_asset(
        client,
        auth,
        category="Kat",
        settings={"x": 1},
        info_sections=[{"title": "Polisa", "text": "nr: 1", "shared": True}],
    )
    # None = bez zmian dla settings / info_sections / category
    res = client.put(f"/api/assets/{a['id']}", json={"name": "Nowa", "fields": [NUM]}, headers=auth)
    u = res.json()
    assert u["name"] == "Nowa" and u["category"] == "Kat" and u["settings"] == {"x": 1}
    assert u["info_sections"][0]["title"] == "Polisa"
    # "" / [] czyści
    res = client.put(
        f"/api/assets/{a['id']}",
        json={"name": "Nowa", "fields": [], "category": "", "info_sections": []},
        headers=auth,
    )
    u = res.json()
    assert u["category"] is None and u["info_sections"] == []


def test_update_missing_asset(client, auth):
    assert client.put("/api/assets/999", json={"name": "X"}, headers=auth).status_code == 404


def test_reorder(client, auth):
    ids = [a["id"] for a in client.get("/api/assets", headers=auth).json()]
    assert client.put("/api/assets/order", json={"ids": ids[::-1]}, headers=auth).status_code == 204
    assert [a["id"] for a in client.get("/api/assets", headers=auth).json()] == ids[::-1]
    assert client.put("/api/assets/order", json={"ids": ids[:2]}, headers=auth).status_code == 422
    assert client.put("/api/assets/order", json={"ids": ids + [ids[0]]}, headers=auth).status_code == 422


def test_delete_asset(client, auth):
    a = make_asset(client, auth)
    assert client.delete(f"/api/assets/{a['id']}", headers=auth).status_code == 204
    assert client.delete(f"/api/assets/{a['id']}", headers=auth).status_code == 404


def test_delete_blocked_by_confirmed_record(client, auth):
    a = make_asset(client, auth, fields=[NUM])
    r = client.post(f"/api/assets/{a['id']}/records", json={"values": {"kwota": "1"}}, headers=auth).json()
    client.post(f"/api/assets/{a['id']}/records/{r['id']}/confirm", headers=auth)
    res = client.delete(f"/api/assets/{a['id']}", headers=auth)
    assert res.status_code == 409 and "(1)" in res.json()["detail"]


def test_delete_blocked_by_confirmed_month(client, auth):
    a = make_asset(client, auth, valuation="budget")
    m = client.post(f"/api/assets/{a['id']}/budget/months", json={"month": "2026-01"}, headers=auth).json()
    month_id = m["months"][0]["id"]
    client.post(f"/api/assets/{a['id']}/budget/months/{month_id}/confirm", headers=auth)
    res = client.delete(f"/api/assets/{a['id']}", headers=auth)
    assert res.status_code == 409 and "miesiące" in res.json()["detail"]


def test_other_owner_asset_is_404(client, auth, other_owner):
    a = make_asset(client, auth, fields=[NUM])
    assert client.get(f"/api/assets/{a['id']}/records", headers=other_owner).status_code == 404
    assert client.put(f"/api/assets/{a['id']}", json={"name": "X"}, headers=other_owner).status_code == 404
    assert client.get(f"/api/assets/{a['id']}/budget", headers=other_owner).status_code == 404
    assert client.get("/api/assets", headers=other_owner).json() == []


def test_gold_price(client, auth):
    p = client.get("/api/prices/gold", headers=auth).json()
    assert p == {"date": "2026-12-01", "price_per_gram": "400.5", "source": "NBP", "warning": None}


def test_shared_sections_grouped(client, auth, guest):
    make_asset(client, auth, name="A", category="Kat", info_sections=[{"title": "Jawna", "text": "t", "shared": True}])
    make_asset(client, auth, name="B", category="Kat", info_sections=[{"title": "Tajna", "text": "t"}])
    make_asset(client, auth, name="C", info_sections=[{"title": "Luźna", "text": "x", "shared": True}])
    groups = client.get("/api/shared", headers=guest).json()
    assert groups == [
        {"category": "Kat", "pages": [{"name": "A", "sections": [{"title": "Jawna", "text": "t"}]}]},
        {"category": None, "pages": [{"name": "C", "sections": [{"title": "Luźna", "text": "x"}]}]},
    ]
    assert client.get("/api/shared", headers=auth).json() == groups
