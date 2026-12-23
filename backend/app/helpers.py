"""Drobne helpery bazy i API wspólne dla routerów."""

from collections.abc import Iterable
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import InstrumentedAttribute, Session

# status.HTTP_422_UNPROCESSABLE_ENTITY jest przestarzałe w nowym Starlette,
# a nowa nazwa nie istnieje w starszym – liczba działa wszędzie
HTTP_422 = 422


def utc(dt: datetime | None) -> datetime | None:
    """SQLite zwraca czas bez strefy – zapisujemy zawsze w UTC."""
    return dt.replace(tzinfo=dt.tzinfo or timezone.utc) if dt else None


def next_position(db: Session, column: InstrumentedAttribute, *where) -> int:
    """Pozycja na końcu listy: max + 1 albo 0 dla pustej."""
    max_pos = db.scalar(select(func.max(column)).where(*where))
    return max_pos + 1 if max_pos is not None else 0


def count(db: Session, model, *where) -> int:
    return db.scalar(select(func.count()).select_from(model).where(*where))


def apply_order(items: Iterable, ids: list[int], detail: str) -> None:
    """Ustawia `position` wg listy id; lista musi zawierać każdy element dokładnie raz."""
    by_id = {item.id: item for item in items}
    if len(ids) != len(by_id) or set(ids) != set(by_id):
        raise HTTPException(HTTP_422, detail)
    for pos, item_id in enumerate(ids):
        by_id[item_id].position = pos
