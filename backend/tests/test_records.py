import pytest

from conftest import make_asset


@pytest.fixture
def asset(client, auth):
    return make_asset(
        client,
        auth,
        fields=[
            {"key": "data", "label": "Data", "type": "date"},
            {"key": "kwota", "label": "Kwota", "type": "number", "sum": True},
            {"key": "koszt", "label": "Koszt", "type": "number", "required": False},
            {"key": "opis", "label": "Opis", "type": "text", "required": False},
            {"key": "suma", "label": "Suma", "type": "total", "sum": True},
            {"key": "roznica", "label": "Różnica", "type": "difference", "sum": True},
        ],
    )


def url(asset, suffix=""):
    return f"/api/assets/{asset['id']}/records{suffix}"


def add(client, auth, asset, values, **params):
    return client.post(url(asset), json={"values": values}, headers=auth, params=params)


def test_create_normalizes_values(client, auth, asset):
    res = add(client, auth, asset, {"data": "2026-03-05", "kwota": "1 234,50", "koszt": 10, "opis": "  x  ", "suma": "999"})
    assert res.status_code == 201, res.text
    r = res.json()
    # pola wyliczane nie są zapisywane, liczby jako tekst bez zbędnych zer
    assert r["values"] == {"data": "2026-03-05", "kwota": "1234.5", "koszt": "10", "opis": "x"}
    assert r["computed"] == {"suma": "1244.5", "roznica": "1224.5"}
    assert r["confirmed_at"] is None and r["created_at"].endswith("Z")


def test_validation_errors(client, auth, asset):
    res = add(client, auth, asset, {"data": "", "kwota": "abc"})
    assert res.status_code == 422
    detail = res.json()["detail"]
    assert "Pole „Data” jest wymagane" in detail
    assert "Pole „Kwota” ma nieprawidłową wartość" in detail
    assert add(client, auth, asset, {"data": "2026-13-01", "kwota": "1"}).status_code == 422
    assert add(client, auth, asset, {"data": "2026-01-01", "kwota": "NaN"}).status_code == 422
    assert add(client, auth, asset, {"data": "2026-01-01", "kwota": "1", "opis": "x" * 501}).status_code == 422


@pytest.mark.parametrize(
    "ftype,raw,expected",
    [
        ("month", "2026-3", "2026-03"),
        ("month", "1800-01", None),
        ("month", "2026-13", None),
        ("year", " 2025 ", "2025"),
        ("year", "3000", None),
        ("year", "abc", None),
    ],
)
def test_month_and_year(client, auth, ftype, raw, expected):
    a = make_asset(client, auth, fields=[{"key": "k", "label": "K", "type": ftype}])
    res = add(client, auth, a, {"k": raw})
    if expected is None:
        assert res.status_code == 422
    else:
        assert res.json()["values"]["k"] == expected


def test_mass_fields(client, auth):
    a = make_asset(
        client,
        auth,
        fields=[{"key": "ilosc", "label": "Ilość", "type": "mass", "unit": "oz", "convert_to": "g", "sum": True}],
    )
    r1 = add(client, auth, a, {"ilosc": {"amount": "1", "unit": "oz"}}).json()
    assert r1["values"]["ilosc"] == {"amount": "1", "unit": "oz"}
    assert r1["computed"]["ilosc"] == "31.1034768"
    r2 = add(client, auth, a, {"ilosc": "0,5"}).json()  # liczba – jednostka domyślna pola
    assert r2["values"]["ilosc"] == {"amount": "0.5", "unit": "oz"}
    r3 = add(client, auth, a, {"ilosc": {"amount": "100", "unit": "g"}}).json()
    assert r3["computed"]["ilosc"] == "100"
    assert add(client, auth, a, {"ilosc": {"amount": "1", "unit": "lb"}}).status_code == 422
    assert add(client, auth, a, {"ilosc": {"amount": "", "unit": "g"}}).status_code == 422  # wymagane
    data = client.get(url(a), headers=auth).json()
    assert data["totals"] == {"ilosc": "146.6552152"}


def test_list_sorted_and_totals(client, auth, asset):
    add(client, auth, asset, {"data": "2026-01-01", "kwota": "10"})
    add(client, auth, asset, {"data": "2026-03-01", "kwota": "20", "koszt": "5"})
    add(client, auth, asset, {"data": "2026-02-01", "kwota": "30"})
    data = client.get(url(asset), headers=auth).json()
    assert [r["values"]["data"] for r in data["records"]] == ["2026-03-01", "2026-02-01", "2026-01-01"]
    assert data["totals"] == {"kwota": "60", "suma": "65", "roznica": "55"}


def test_totals_tolerate_bad_stored_values(client, auth, asset):
    add(client, auth, asset, {"data": "2026-01-01", "kwota": "10", "opis": "abc"})
    # zmiana typu pola z tekstu na liczbę – stare wartości nie psują sum
    fields = asset["fields"]
    fields[3] = {**fields[3], "type": "number", "sum": True}
    client.put(f"/api/assets/{asset['id']}", json={"name": "Test", "fields": fields}, headers=auth)
    data = client.get(url(asset), headers=auth).json()
    assert data["totals"]["opis"] == "0"
    assert data["records"][0]["computed"]["suma"] == "10"


def test_update_and_delete(client, auth, asset):
    r = add(client, auth, asset, {"data": "2026-01-01", "kwota": "10"}).json()
    res = client.put(url(asset, f"/{r['id']}"), json={"values": {"data": "2026-01-02", "kwota": "11"}}, headers=auth)
    assert res.json()["values"]["kwota"] == "11"
    assert client.delete(url(asset, f"/{r['id']}"), headers=auth).status_code == 204
    assert client.delete(url(asset, f"/{r['id']}"), headers=auth).status_code == 404


def test_record_of_other_asset_is_404(client, auth, asset):
    other = make_asset(client, auth, fields=[{"key": "kwota", "label": "Kwota", "type": "number"}])
    r = add(client, auth, other, {"kwota": "1"}).json()
    assert client.delete(url(asset, f"/{r['id']}"), headers=auth).status_code == 404


def test_confirm_locks_record(client, auth, asset):
    r = add(client, auth, asset, {"data": "2026-01-01", "kwota": "10"}).json()
    c1 = client.post(url(asset, f"/{r['id']}/confirm"), headers=auth).json()
    assert c1["confirmed_at"] is not None
    c2 = client.post(url(asset, f"/{r['id']}/confirm"), headers=auth).json()
    assert c2["confirmed_at"] == c1["confirmed_at"]  # ponowne zatwierdzenie nic nie zmienia
    body = {"values": {"data": "2026-01-02", "kwota": "1"}}
    assert client.put(url(asset, f"/{r['id']}"), json=body, headers=auth).status_code == 409
    assert client.delete(url(asset, f"/{r['id']}"), headers=auth).status_code == 409


def test_snapshots(client, auth, asset):
    assert add(client, auth, asset, {"data": "2026-01-01", "wartosc": "1"}, kind="snapshot").status_code == 422
    manual = make_asset(client, auth, valuation="manual", fields=[{"key": "kwota", "label": "Kwota", "type": "number"}])
    res = add(client, auth, manual, {"data": "2026-01-01", "wartosc": "1500,5"}, kind="snapshot")
    assert res.status_code == 201
    assert res.json()["values"] == {"data": "2026-01-01", "wartosc": "1500.5"}
    assert client.get(url(manual), headers=auth).json()["records"] == []
    snaps = client.get(url(manual), params={"kind": "snapshot"}, headers=auth).json()
    assert len(snaps["records"]) == 1 and snaps["totals"] == {}
    assert client.get(url(manual), params={"kind": "inne"}, headers=auth).status_code == 422


def test_gold_valuation(client, auth):
    gold = client.get("/api/assets", headers=auth).json()[0]
    add(client, auth, gold, {"data": "2026-01-01", "ilosc": {"amount": "1", "unit": "oz"}, "cena_kupna": "9000"})
    add(client, auth, gold, {"data": "2026-01-02", "ilosc": {"amount": "10", "unit": "g"}, "cena_kupna": "4000"})
    v = client.get(f"/api/assets/{gold['id']}/valuation", headers=auth).json()
    assert v["grams"] == "41.1034768"
    assert v["value"] == "16461.94"  # 41.1034768 × 400.50, zaokrąglone do groszy
    assert v["price"]["price_per_gram"] == "400.5"
    assert v["warning"] is None


def test_valuation_only_for_gold(client, auth, asset):
    assert client.get(f"/api/assets/{asset['id']}/valuation", headers=auth).status_code == 404
    no_mass = make_asset(client, auth, valuation="gold")
    v = client.get(f"/api/assets/{no_mass['id']}/valuation", headers=auth).json()
    assert v["value"] == "0" and "Masa" in v["warning"]


def test_gold_price_unavailable(client, auth, monkeypatch):
    from app import prices

    def boom():
        raise OSError("brak sieci")

    monkeypatch.setattr(prices, "_fetch_nbp", boom)
    assert client.get("/api/prices/gold", headers=auth).status_code == 503
