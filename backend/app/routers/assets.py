"""Zakładki (aktywa) właściciela: lista, tworzenie, konfiguracja, kolejność, usuwanie."""

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import schemas
from ..deps import DB, OwnedAsset, Owner
from ..helpers import apply_order, count, next_position
from ..models import Asset, BudgetMonth, Record

router = APIRouter(prefix="/api/assets", tags=["assets"])


def asset_out(a: Asset) -> schemas.AssetOut:
    return schemas.AssetOut(
        id=a.id,
        name=a.name,
        position=a.position,
        fields=a.fields,
        valuation=a.valuation,
        settings=a.settings,
        info_sections=a.info_sections or [],
        category=a.category,
    )


def _user_assets(db: Session, user_id: int):
    return db.scalars(select(Asset).where(Asset.user_id == user_id).order_by(Asset.position, Asset.id))


@router.get("", response_model=list[schemas.AssetOut])
def list_assets(user: Owner, db: DB):
    return [asset_out(a) for a in _user_assets(db, user.id)]


@router.post("", response_model=schemas.AssetOut, status_code=201)
def create_asset(data: schemas.AssetIn, user: Owner, db: DB):
    asset = Asset(
        user_id=user.id,
        name=data.name.strip(),
        position=next_position(db, Asset.position, Asset.user_id == user.id),
        fields=[f.model_dump() for f in data.fields],
        valuation=data.valuation,
        settings=data.settings,
        info_sections=[s.model_dump() for s in data.info_sections] if data.info_sections else None,
        category=(data.category or "").strip() or None,
    )
    db.add(asset)
    db.commit()
    return asset_out(asset)


# Musi być przed /{asset_id}
@router.put("/order", status_code=204)
def reorder_assets(data: schemas.AssetOrderIn, user: Owner, db: DB):
    apply_order(_user_assets(db, user.id), data.ids, "Lista zakładek się nie zgadza")
    db.commit()
    return Response(status_code=204)


@router.put("/{asset_id}", response_model=schemas.AssetOut)
def update_asset(data: schemas.AssetIn, asset: OwnedAsset, db: DB):
    asset.name = data.name.strip()
    asset.fields = [f.model_dump() for f in data.fields]
    asset.valuation = data.valuation
    if data.settings is not None:
        asset.settings = data.settings
    if data.info_sections is not None:
        asset.info_sections = [s.model_dump() for s in data.info_sections] or None
    if data.category is not None:
        asset.category = data.category.strip() or None
    db.commit()
    return asset_out(asset)


@router.delete("/{asset_id}", status_code=204)
def delete_asset(asset: OwnedAsset, db: DB):
    confirmed = count(db, Record, Record.asset_id == asset.id, Record.confirmed_at.is_not(None))
    if confirmed:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Zakładka ma zatwierdzone rekordy ({confirmed}) – nie można jej usunąć",
        )
    locked_months = count(db, BudgetMonth, BudgetMonth.asset_id == asset.id, BudgetMonth.confirmed_at.is_not(None))
    if locked_months:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Zakładka ma zatwierdzone miesiące ({locked_months}) – nie można jej usunąć",
        )
    db.delete(asset)
    db.commit()
    return Response(status_code=204)
