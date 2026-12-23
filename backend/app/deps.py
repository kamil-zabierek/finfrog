"""Wspólne zależności FastAPI: sesja bazy, zalogowany użytkownik, zakładka właściciela.

FastAPI cache'uje zależności w obrębie żądania, więc `DB` w endpoincie i w `get_owned_asset`
to ta sama sesja.
"""

from typing import Annotated

from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from .db import get_db
from .models import Asset, User
from .security import get_admin_user, get_current_user, get_owner_user

DB = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
Owner = Annotated[User, Depends(get_owner_user)]
Admin = Annotated[User, Depends(get_admin_user)]


def get_owned_asset(asset_id: int, user: Owner, db: DB) -> Asset:
    """Zakładka z adresu – tylko własna (cudza wygląda jak nieistniejąca)."""
    asset = db.get(Asset, asset_id)
    if asset is None or asset.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono zakładki")
    return asset


OwnedAsset = Annotated[Asset, Depends(get_owned_asset)]


def get_budget_asset(asset: OwnedAsset) -> Asset:
    if asset.valuation != "budget":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ta zakładka nie jest budżetem")
    return asset


BudgetAsset = Annotated[Asset, Depends(get_budget_asset)]
