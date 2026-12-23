"""Kurs złota z NBP i wycena rynkowa zakładki typu „gold”."""

from decimal import Decimal

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import schemas
from ..deps import DB, OwnedAsset, Owner
from ..models import Record
from ..prices import get_gold_price
from ..units import convert_mass, fmt_decimal, read_mass

router = APIRouter(prefix="/api", tags=["prices"])


def _gold_price_out(db: Session) -> schemas.GoldPriceOut:
    price, warning = get_gold_price(db)
    if price is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Kurs złota z NBP jest chwilowo niedostępny")
    return schemas.GoldPriceOut(date=price.day, price_per_gram=price.price_per_gram, warning=warning)


@router.get("/prices/gold", response_model=schemas.GoldPriceOut)
def gold_price(_user: Owner, db: DB):
    return _gold_price_out(db)


@router.get("/assets/{asset_id}/valuation", response_model=schemas.ValuationOut)
def asset_valuation(asset: OwnedAsset, db: DB):
    if asset.valuation != "gold":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ta zakładka nie ma wyceny rynkowej")

    # Masa z pierwszego pola typu „Masa”, przeliczona na gramy
    mass_field = next((f for f in asset.fields if f["type"] == "mass"), None)
    grams = Decimal(0)
    if mass_field is not None:
        records = db.scalars(select(Record).where(Record.asset_id == asset.id, Record.kind == "entry"))
        for r in records:
            mass = read_mass(mass_field, (r.values or {}).get(mass_field["key"]))
            if mass is not None:
                grams += convert_mass(*mass, "g")

    price = _gold_price_out(db)
    value = (grams * Decimal(price.price_per_gram)).quantize(Decimal("0.01"))
    return schemas.ValuationOut(
        grams=fmt_decimal(grams),
        price=price,
        value=fmt_decimal(value) if value else "0",
        warning=None if mass_field else "Dodaj w konfiguracji zakładki pole typu „Masa”",
    )
