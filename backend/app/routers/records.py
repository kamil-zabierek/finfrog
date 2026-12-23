"""Rekordy zakładki: zwykłe wpisy (kind="entry") i wyceny portfela (kind="snapshot")."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import schemas
from ..deps import DB, OwnedAsset
from ..fields import clean_values, column_totals, computed_values, fields_for, newest_first_key
from ..helpers import HTTP_422, utc
from ..models import Asset, Record

router = APIRouter(prefix="/api/assets/{asset_id}/records", tags=["records"])


def _get_record(db: Session, asset: Asset, record_id: int) -> Record:
    record = db.get(Record, record_id)
    if record is None or record.asset_id != asset.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono rekordu")
    return record


def _get_editable(db: Session, asset: Asset, record_id: int) -> Record:
    record = _get_record(db, asset, record_id)
    if record.confirmed_at is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Rekord jest zatwierdzony – nie można go edytować ani usunąć"
        )
    return record


def _record_out(asset: Asset, r: Record) -> schemas.RecordOut:
    values = r.values or {}
    return schemas.RecordOut(
        id=r.id,
        values=values,
        computed=computed_values(fields_for(asset, r.kind), values),
        created_at=utc(r.created_at),
        updated_at=utc(r.updated_at),
        confirmed_at=utc(r.confirmed_at),
    )


@router.get("", response_model=schemas.RecordsOut)
def list_records(asset: OwnedAsset, db: DB, kind: schemas.RecordKind = Query("entry")):
    fields = fields_for(asset, kind)
    records = list(db.scalars(select(Record).where(Record.asset_id == asset.id, Record.kind == kind)))
    records.sort(key=newest_first_key(fields), reverse=True)  # najnowsze na górze
    out = [_record_out(asset, r) for r in records]
    totals = column_totals(fields, [(ro.values, ro.computed) for ro in out])
    return schemas.RecordsOut(records=out, totals=totals)


@router.post("", response_model=schemas.RecordOut, status_code=201)
def create_record(data: schemas.RecordIn, asset: OwnedAsset, db: DB, kind: schemas.RecordKind = Query("entry")):
    if kind == "snapshot" and asset.valuation != "manual":
        raise HTTPException(HTTP_422, "Wyceny portfela wymagają w konfiguracji zakładki wyceny „ręcznej”")
    record = Record(asset_id=asset.id, kind=kind, values=clean_values(fields_for(asset, kind), data.values))
    db.add(record)
    db.commit()
    return _record_out(asset, record)


@router.put("/{record_id}", response_model=schemas.RecordOut)
def update_record(record_id: int, data: schemas.RecordIn, asset: OwnedAsset, db: DB):
    record = _get_editable(db, asset, record_id)
    record.values = clean_values(fields_for(asset, record.kind), data.values)
    db.commit()
    return _record_out(asset, record)


@router.delete("/{record_id}", status_code=204)
def delete_record(record_id: int, asset: OwnedAsset, db: DB):
    db.delete(_get_editable(db, asset, record_id))
    db.commit()
    return Response(status_code=204)


@router.post("/{record_id}/confirm", response_model=schemas.RecordOut)
def confirm_record(record_id: int, asset: OwnedAsset, db: DB):
    record = _get_record(db, asset, record_id)
    if record.confirmed_at is None:
        record.confirmed_at = datetime.now(timezone.utc)
        db.commit()
    return _record_out(asset, record)
