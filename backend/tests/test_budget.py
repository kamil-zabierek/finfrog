from datetime import date

import pytest

from conftest import make_asset


@pytest.fixture
def budget(client, auth):
    a = make_asset(client, auth, name="Budżet", valuation="budget")
    base = f"/api/assets/{a['id']}/budget"

    def call(method, path="", body=None, status=200):
        res = client.request(method, base + path, json=body, headers=auth)
        assert res.status_code == status, res.text
        return res.json()

    return call


def row_id(state, label):
    return next(r["id"] for r in state["rows"] if r["label"] == label)


def test_not_a_budget(client, auth):
    a = make_asset(client, auth)
    assert client.get(f"/api/assets/{a['id']}/budget", headers=auth).status_code == 404


def test_empty_state(budget):
    assert budget("GET") == {"rows": [], "months": []}


def test_rows(budget):
    budget("POST", "/rows", {"label": "", "kind": "expense"}, status=422)
    s = budget("POST", "/rows", {"label": " Pensja ", "kind": "income"}, status=201)
    s = budget("POST", "/rows", {"label": "", "kind": "separator"}, status=201)
    s = budget("POST", "/rows", {"label": "Prąd", "note": " 12 34 ", "kind": "expense"}, status=201)
    assert [(r["label"], r["kind"], r["note"]) for r in s["rows"]] == [
        ("Pensja", "income", None),
        ("", "separator", None),
        ("Prąd", "expense", "12 34"),
    ]
    ids = [r["id"] for r in s["rows"]]
    s = budget("PUT", "/rows/order", {"ids": ids[::-1]})
    assert [r["id"] for r in s["rows"]] == ids[::-1]
    budget("PUT", "/rows/order", {"ids": ids[:1]}, status=422)

    s = budget("PATCH", f"/rows/{ids[2]}", {"label": " Gaz ", "note": "", "hidden": True, "kind": "info"})
    r = next(r for r in s["rows"] if r["id"] == ids[2])
    assert (r["label"], r["note"], r["hidden"], r["kind"]) == ("Gaz", None, True, "info")

    s = budget("DELETE", f"/rows/{ids[1]}")
    assert ids[1] not in [r["id"] for r in s["rows"]]
    budget("PATCH", "/rows/9999", {"label": "x"}, status=404)


def test_months(budget):
    s = budget("POST", "/months", {}, status=201)
    assert s["months"][0]["month"] == date.today().strftime("%Y-%m")
    budget("POST", "/months", {"month": s["months"][0]["month"]}, status=409)
    budget("POST", "/months", {"month": "2026-13"}, status=422)

    budget("DELETE", f"/months/{s['months'][0]['id']}")
    budget("POST", "/months", {"month": "2025-12"}, status=201)
    s = budget("POST", "/months", {}, status=201)  # kolejny po ostatnim, przez rok
    assert [m["month"] for m in s["months"]] == ["2025-12", "2026-01"]

    for _ in range(3):
        s = budget("POST", "/months", {}, status=201)
    s = budget("POST", "/months/hide-older", {"keep": 3})
    assert [m["hidden"] for m in s["months"]] == [True, True, False, False, False]
    s = budget("PATCH", f"/months/{s['months'][0]['id']}", {"hidden": False})
    assert s["months"][0]["hidden"] is False
    budget("PATCH", "/months/9999", {"hidden": True}, status=404)


def test_cells_and_totals(budget):
    budget("POST", "/rows", {"label": "Pensja", "kind": "income"}, status=201)
    budget("POST", "/rows", {"label": "Prąd", "kind": "expense"}, status=201)
    budget("POST", "/rows", {"label": "Nadpłata", "kind": "info"}, status=201)
    s = budget("POST", "/rows", {"label": "", "kind": "separator"}, status=201)
    s = budget("POST", "/months", {"month": "2026-01"}, status=201)
    m = s["months"][0]["id"]
    income, power, extra, sep = (r["id"] for r in s["rows"])

    budget("PUT", f"/months/{m}/cells/{income}", {"amount": "5 000,00"})
    budget("PUT", f"/months/{m}/cells/{power}", {"amount": 300.5})
    budget("PUT", f"/months/{m}/cells/{power}", {"paid": True})  # kwota zostaje
    budget("PUT", f"/months/{m}/cells/{extra}", {"amount": "1000"})
    budget("PUT", f"/months/{m}/cells/{sep}", {"amount": "1"}, status=422)
    budget("PUT", f"/months/{m}/cells/{power}", {"amount": "abc"}, status=422)
    s = budget("POST", f"/months/{m}/extras", {"label": " Kino ", "amount": "49,5"}, status=201)
    month = s["months"][0]
    assert month["cells"][str(income)] == {"amount": "5000", "paid": False}
    assert month["cells"][str(power)] == {"amount": "300.5", "paid": True}
    assert month["extras"][0]["label"] == "Kino"
    assert month["totals"] == {
        "income": "5000",
        "expenses": "350",
        "remaining": "4650",
        "set_aside": "1000",
        "after_set_aside": "3650",
    }

    # pusta kwota i brak „zapłacone” usuwa komórkę
    budget("PUT", f"/months/{m}/cells/{power}", {"paid": False})
    s = budget("PUT", f"/months/{m}/cells/{power}", {"amount": ""})
    assert str(power) not in s["months"][0]["cells"]

    e = s["months"][0]["extras"][0]["id"]
    s = budget("PUT", f"/extras/{e}", {"label": "Teatr", "amount": "100"})
    assert s["months"][0]["extras"][0] == {"id": e, "label": "Teatr", "amount": "100"}
    assert s["months"][0]["totals"]["expenses"] == "100"
    s = budget("DELETE", f"/extras/{e}")
    assert s["months"][0]["extras"] == []
    budget("DELETE", "/extras/9999", status=404)


def test_confirmed_month_is_locked(budget):
    s = budget("POST", "/rows", {"label": "Prąd", "kind": "expense"}, status=201)
    s = budget("POST", "/rows", {"label": "Woda", "kind": "expense"}, status=201)
    power, water = row_id(s, "Prąd"), row_id(s, "Woda")
    s = budget("POST", "/months", {"month": "2026-01"}, status=201)
    m = s["months"][0]["id"]
    budget("PUT", f"/months/{m}/cells/{power}", {"amount": "100"})
    s = budget("POST", f"/months/{m}/extras", {"label": "x", "amount": "1"}, status=201)
    e = s["months"][0]["extras"][0]["id"]

    s = budget("POST", f"/months/{m}/confirm")
    confirmed = s["months"][0]["confirmed_at"]
    assert confirmed is not None and confirmed.endswith("Z")  # UTC, ten sam format co w rekordach
    assert budget("POST", f"/months/{m}/confirm")["months"][0]["confirmed_at"] == confirmed

    detail = budget("PUT", f"/months/{m}/cells/{water}", {"amount": "1"}, status=409)["detail"]
    assert "1.2026" in detail
    budget("DELETE", f"/months/{m}", status=409)
    budget("POST", f"/months/{m}/extras", {"label": "y"}, status=409)
    budget("PUT", f"/extras/{e}", {"label": "z"}, status=409)
    budget("DELETE", f"/extras/{e}", status=409)
    # ukrywanie to tylko widok – dozwolone
    budget("PATCH", f"/months/{m}", {"hidden": True})

    # pozycja z kwotą w zatwierdzonym miesiącu
    budget("PATCH", f"/rows/{power}", {"kind": "income"}, status=409)
    budget("DELETE", f"/rows/{power}", status=409)
    budget("PATCH", f"/rows/{power}", {"label": "Prąd 2", "kind": "expense"})
    # pozycja bez kwot – można zmienić i usunąć
    budget("PATCH", f"/rows/{water}", {"kind": "income"})
    budget("DELETE", f"/rows/{water}")
