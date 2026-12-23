"""Pola rekordów zakładki: walidacja wpisanych wartości, wartości wyliczane i sumy kolumn."""

from collections.abc import Callable
from datetime import date
from decimal import Decimal, InvalidOperation

from fastapi import HTTPException

from .helpers import HTTP_422
from .models import Asset
from .units import MASS_UNITS, convert_mass, fmt_decimal, parse_decimal, read_mass, to_decimal

# Typy pól (FieldDef.type)
COMPUTED_TYPES = ("total", "difference")  # wyliczane – nie wpisuje się ich i nie zapisuje
FROM_COMPUTED_TYPES = ("mass", *COMPUTED_TYPES)  # suma kolumny z wartości wyliczanej
SUMMABLE_TYPES = ("number", *FROM_COMPUTED_TYPES)
DATE_TYPES = ("date", "month", "year")

MAX_TEXT_LEN = 500
MIN_YEAR, MAX_YEAR = 1900, 2200

# Stałe pola wyceny portfela (rekordy kind="snapshot")
SNAPSHOT_FIELDS = [
    {"key": "data", "label": "Data", "type": "date", "required": True, "sum": False},
    {"key": "wartosc", "label": "Wartość portfela", "type": "number", "required": True, "sum": False},
]


def fields_for(asset: Asset, kind: str) -> list[dict]:
    return SNAPSHOT_FIELDS if kind == "snapshot" else asset.fields


# ---------- walidacja ----------
# Parser dostaje definicję pola i niepustą wartość; błędna wartość -> ValueError / InvalidOperation

def _parse_number(_f: dict, raw) -> str:
    return fmt_decimal(parse_decimal(raw))


def _parse_mass(f: dict, raw) -> dict:
    if isinstance(raw, dict):
        amount, unit = raw.get("amount"), raw.get("unit") or f.get("unit")
    else:
        amount, unit = raw, f.get("unit")
    if unit not in MASS_UNITS or isinstance(amount, (dict, list)):
        raise ValueError
    return {"amount": fmt_decimal(parse_decimal(amount)), "unit": unit}


def _parse_date(_f: dict, raw) -> str:
    return date.fromisoformat(str(raw)).isoformat()


def _parse_month(_f: dict, raw) -> str:
    y, m = (int(part) for part in str(raw).strip().split("-"))
    if not (MIN_YEAR <= y <= MAX_YEAR and 1 <= m <= 12):
        raise ValueError
    return f"{y:04d}-{m:02d}"


def _parse_year(_f: dict, raw) -> str:
    year = int(str(raw).strip())
    if not MIN_YEAR <= year <= MAX_YEAR:
        raise ValueError
    return str(year)


def _parse_text(_f: dict, raw) -> str:
    text = str(raw).strip()
    if len(text) > MAX_TEXT_LEN:
        raise ValueError
    return text


PARSERS: dict[str, Callable[[dict, object], object]] = {
    "number": _parse_number,
    "mass": _parse_mass,
    "date": _parse_date,
    "month": _parse_month,
    "year": _parse_year,
    "text": _parse_text,
}


def _is_empty(f: dict, raw) -> bool:
    if isinstance(raw, dict) and f["type"] == "mass":
        return str(raw.get("amount") or "").strip() == ""
    return raw is None or (isinstance(raw, str) and raw.strip() == "")


def clean_values(fields: list[dict], values: dict) -> dict:
    """Waliduje i normalizuje wartości rekordu wg definicji pól zakładki (błędy -> 422)."""
    out: dict = {}
    errors: list[str] = []
    for f in fields:
        if f["type"] in COMPUTED_TYPES:
            continue
        key, label = f["key"], f["label"]
        raw = values.get(key)
        if _is_empty(f, raw):
            if f.get("required", True):
                errors.append(f"Pole „{label}” jest wymagane")
            continue
        try:
            out[key] = PARSERS.get(f["type"], _parse_text)(f, raw)
        except (InvalidOperation, ValueError):
            errors.append(f"Pole „{label}” ma nieprawidłową wartość")
    if errors:
        raise HTTPException(HTTP_422, "; ".join(errors))
    return out


# ---------- wartości wyliczane i sumy ----------

def computed_values(fields: list[dict], values: dict) -> dict[str, str]:
    """Masa w jednostce docelowej, suma pól liczbowych (typ „total”),
    różnica: pierwsze pole liczbowe minus pozostałe (typ „difference”)."""
    nums = [to_decimal(values.get(g["key"])) for g in fields if g["type"] == "number"]
    out: dict[str, str] = {}
    for f in fields:
        if f["type"] == "total":
            out[f["key"]] = fmt_decimal(sum(nums, Decimal(0)))
        elif f["type"] == "difference":
            if nums:
                out[f["key"]] = fmt_decimal(nums[0] - sum(nums[1:], Decimal(0)))
        elif f["type"] == "mass":
            mass = read_mass(f, values.get(f["key"]))
            if mass is not None:
                out[f["key"]] = fmt_decimal(convert_mass(*mass, f.get("convert_to") or "g"))
    return out


def column_totals(fields: list[dict], rows: list[tuple[dict, dict]]) -> dict[str, str]:
    """Sumy kolumn z włączonym „sum”. rows: (values, computed) każdego rekordu.
    Dla masy i pól wyliczanych sumujemy wartość wyliczaną (klucz pola = kolumna wyliczana)."""
    totals: dict[str, str] = {}
    for f in fields:
        if f["type"] not in SUMMABLE_TYPES or not f.get("sum"):
            continue
        use_computed = f["type"] in FROM_COMPUTED_TYPES
        total = sum(
            (to_decimal((computed if use_computed else values).get(f["key"])) for values, computed in rows),
            Decimal(0),
        )
        totals[f["key"]] = fmt_decimal(total)
    return totals


def newest_first_key(fields: list[dict]) -> Callable:
    """Klucz sortowania rekordów: wg pierwszego pola typu data, potem wg kolejności dodania."""
    date_key = next((f["key"] for f in fields if f["type"] in DATE_TYPES), None)
    return lambda r: (((r.values or {}).get(date_key) or "") if date_key else "", r.id)
