"""Budżet miesięczny (zakładka typu „budget”): pozycje w wierszach, miesiące w kolumnach.

Każda zmiana zwraca pełny stan budżetu – frontend po prostu podmienia dane.
"""

from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import DB, BudgetAsset
from ..helpers import HTTP_422, utc
from ..models import Asset, BudgetCell, BudgetExtra, BudgetMonth, BudgetRow
from ..units import fmt_decimal, parse_decimal, to_decimal

router = APIRouter(prefix="/api/assets/{asset_id}/budget", tags=["budget"])

# income – wpływ; expense – wydatek; info – kwota odkładana (np. nadpłata, oszczędności):
# pokazywana pod „Pozostało”, nie wlicza się do wydatków, ale pomniejsza „Pozostało po odłożeniu”
RowKind = Literal["income", "expense", "info", "separator"]
MONTH_RE = r"^\d{4}-(0[1-9]|1[0-2])$"


# ---------- schematy ----------

class RowSave(BaseModel):
    id: int | None = None  # None = nowa pozycja
    label: str = Field(default="", max_length=100)
    note: str | None = Field(default=None, max_length=200)
    kind: RowKind = "expense"
    hidden: bool = False


class RowsIn(BaseModel):
    # Cała lista pozycji w docelowej kolejności; pozycje spoza listy zostaną usunięte
    rows: list[RowSave] = Field(max_length=500)


class RowPatch(BaseModel):
    label: str | None = Field(default=None, max_length=100)
    note: str | None = Field(default=None, max_length=200)
    kind: RowKind | None = None
    hidden: bool | None = None


class MonthIn(BaseModel):
    month: str | None = Field(default=None, pattern=MONTH_RE)  # brak = kolejny miesiąc


class MonthPatch(BaseModel):
    hidden: bool


class HideOlderIn(BaseModel):
    keep: int = Field(default=3, ge=1, le=24)  # ile najnowszych miesięcy zostawić widocznych


class CellIn(BaseModel):
    amount: str | float | int | None = None
    paid: bool | None = None


class ExtraIn(BaseModel):
    label: str = Field(default="", max_length=200)
    amount: str | float | int | None = None


# Odpowiedź każdego endpointu: pełny stan budżetu (kwoty jako tekst, jak w rekordach)

class RowOut(BaseModel):
    id: int
    label: str
    note: str | None
    kind: RowKind
    hidden: bool


class CellOut(BaseModel):
    amount: str | None
    paid: bool


class ExtraOut(BaseModel):
    id: int
    label: str
    amount: str | None


class MonthTotals(BaseModel):
    income: str
    expenses: str  # wydatki + sekcja „Dodatkowe”
    remaining: str  # income − expenses
    set_aside: str  # pozycje odkładane („info”)
    after_set_aside: str  # remaining − set_aside


class MonthOut(BaseModel):
    id: int
    month: str  # RRRR-MM
    hidden: bool
    confirmed_at: datetime | None
    cells: dict[str, CellOut]  # klucz: id pozycji
    extras: list[ExtraOut]
    totals: MonthTotals


class BudgetOut(BaseModel):
    rows: list[RowOut]
    months: list[MonthOut]


# ---------- pomocnicze ----------

def _month(db: Session, asset: Asset, month_id: int) -> BudgetMonth:
    m = db.get(BudgetMonth, month_id)
    if m is None or m.asset_id != asset.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono miesiąca")
    return m


def _ensure_open(month: BudgetMonth) -> None:
    if month.confirmed_at is not None:
        y, m = month.month.split("-")
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"Miesiąc {int(m)}.{y} jest zatwierdzony – nie można go zmieniać"
        )


def _locked_row_ids(db: Session, asset: Asset) -> set[int]:
    """Pozycje z kwotami w zatwierdzonych miesiącach – nie można ich usunąć ani zmienić ich rodzaju."""
    return set(db.scalars(
        select(BudgetCell.row_id)
        .join(BudgetMonth, BudgetCell.month_id == BudgetMonth.id)
        .where(BudgetMonth.asset_id == asset.id, BudgetMonth.confirmed_at.is_not(None))
    ))


def _locked_error(row: BudgetRow, action: str) -> HTTPException:
    name = f"„{row.label}”" if row.label else "(separator)"
    return HTTPException(
        status.HTTP_409_CONFLICT, f"Pozycja {name} ma kwoty w zatwierdzonych miesiącach – nie można {action}"
    )


def _row(db: Session, asset: Asset, row_id: int) -> BudgetRow:
    r = db.get(BudgetRow, row_id)
    if r is None or r.asset_id != asset.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono pozycji")
    return r


def _amount(raw) -> str | None:
    if raw is None or str(raw).strip() == "":
        return None
    try:
        return fmt_decimal(parse_decimal(raw))
    except (InvalidOperation, ValueError):
        raise HTTPException(HTTP_422, f"Nieprawidłowa kwota: {raw}")


def _next_month(ym: str) -> str:
    y, m = map(int, ym.split("-"))
    return f"{y + (m == 12)}-{m % 12 + 1:02d}"


def _month_out(m: BudgetMonth, kinds: dict[int, str]) -> MonthOut:
    sums = {"income": Decimal(0), "expense": Decimal(0), "info": Decimal(0)}
    for c in m.cells:
        kind = kinds.get(c.row_id)
        if kind in sums:
            sums[kind] += to_decimal(c.amount)
    income = sums["income"]
    expenses = sums["expense"] + sum((to_decimal(e.amount) for e in m.extras), Decimal(0))
    set_aside = sums["info"]
    return MonthOut(
        id=m.id,
        month=m.month,
        hidden=m.hidden,
        confirmed_at=utc(m.confirmed_at),
        cells={str(c.row_id): CellOut(amount=c.amount, paid=c.paid) for c in m.cells},
        extras=[ExtraOut(id=e.id, label=e.label, amount=e.amount) for e in m.extras],
        totals=MonthTotals(
            income=fmt_decimal(income),
            expenses=fmt_decimal(expenses),
            remaining=fmt_decimal(income - expenses),
            set_aside=fmt_decimal(set_aside),
            after_set_aside=fmt_decimal(income - expenses - set_aside),
        ),
    )


def _state(db: Session, asset: Asset) -> BudgetOut:
    rows = db.scalars(
        select(BudgetRow).where(BudgetRow.asset_id == asset.id).order_by(BudgetRow.position, BudgetRow.id)
    ).all()
    months = db.scalars(
        select(BudgetMonth).where(BudgetMonth.asset_id == asset.id).order_by(BudgetMonth.month)
    ).all()
    kinds = {r.id: r.kind for r in rows}
    return BudgetOut(
        rows=[RowOut(id=r.id, label=r.label, note=r.note, kind=r.kind, hidden=r.hidden) for r in rows],
        months=[_month_out(m, kinds) for m in months],
    )


# ---------- odczyt ----------

@router.get("", response_model=BudgetOut)
def get_budget(asset: BudgetAsset, db: DB):
    return _state(db, asset)


# ---------- pozycje (wiersze) ----------

@router.put("/rows", response_model=BudgetOut)
def save_rows(data: RowsIn, asset: BudgetAsset, db: DB):
    """Zapisuje całą listę pozycji naraz – nowe, zmienione, usunięte i kolejność – w jednej transakcji.
    Przy błędzie nic nie zostaje zapisane."""
    existing = {r.id: r for r in db.scalars(select(BudgetRow).where(BudgetRow.asset_id == asset.id))}
    kept = [r.id for r in data.rows if r.id is not None]
    if len(kept) != len(set(kept)) or not set(kept) <= existing.keys():
        raise HTTPException(HTTP_422, "Lista pozycji się nie zgadza – odśwież stronę")
    if any(r.kind != "separator" and not r.label.strip() for r in data.rows):
        raise HTTPException(HTTP_422, "Każda pozycja (poza separatorem) musi mieć nazwę")

    # Najpierw wszystkie sprawdzenia, potem zmiany
    locked = _locked_row_ids(db, asset)
    removed = [row for row_id, row in existing.items() if row_id not in kept]
    for row in removed:
        if row.id in locked:
            raise _locked_error(row, "jej usunąć")
    for r in data.rows:
        if r.id is not None and r.id in locked and r.kind != existing[r.id].kind:
            raise _locked_error(existing[r.id], "zmienić jej rodzaju")

    for row in removed:
        db.delete(row)
    for pos, r in enumerate(data.rows):
        row = existing[r.id] if r.id is not None else BudgetRow(asset_id=asset.id)
        row.position = pos
        row.label = r.label.strip()
        row.note = (r.note or "").strip() or None
        row.kind = r.kind
        row.hidden = r.hidden
        db.add(row)
    db.commit()
    return _state(db, asset)


@router.patch("/rows/{row_id}", response_model=BudgetOut)
def update_row(row_id: int, data: RowPatch, asset: BudgetAsset, db: DB):
    row = _row(db, asset, row_id)
    if data.label is not None:
        row.label = data.label.strip()
    if data.note is not None:
        row.note = data.note.strip() or None
    if data.hidden is not None:
        row.hidden = data.hidden  # tylko widok – sumy liczą się bez zmian
    if data.kind is not None and data.kind != row.kind:
        if row.id in _locked_row_ids(db, asset):
            raise _locked_error(row, "zmienić jej rodzaju")
        row.kind = data.kind
    db.commit()
    return _state(db, asset)


# ---------- miesiące (kolumny) ----------

@router.post("/months", status_code=201, response_model=BudgetOut)
def add_month(data: MonthIn, asset: BudgetAsset, db: DB):
    month = data.month
    if month is None:
        last = db.scalar(select(func.max(BudgetMonth.month)).where(BudgetMonth.asset_id == asset.id))
        month = _next_month(last) if last else date.today().strftime("%Y-%m")
    if db.scalar(select(BudgetMonth).where(BudgetMonth.asset_id == asset.id, BudgetMonth.month == month)):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Miesiąc {month} już istnieje")
    db.add(BudgetMonth(asset_id=asset.id, month=month))
    db.commit()
    return _state(db, asset)


# Musi być przed /months/{month_id}
@router.post("/months/hide-older", response_model=BudgetOut)
def hide_older(data: HideOlderIn, asset: BudgetAsset, db: DB):
    months = db.scalars(
        select(BudgetMonth).where(BudgetMonth.asset_id == asset.id).order_by(BudgetMonth.month)
    ).all()
    for i, m in enumerate(months):
        m.hidden = i < len(months) - data.keep
    db.commit()
    return _state(db, asset)


@router.patch("/months/{month_id}", response_model=BudgetOut)
def update_month(month_id: int, data: MonthPatch, asset: BudgetAsset, db: DB):
    _month(db, asset, month_id).hidden = data.hidden
    db.commit()
    return _state(db, asset)


@router.delete("/months/{month_id}", response_model=BudgetOut)
def delete_month(month_id: int, asset: BudgetAsset, db: DB):
    month = _month(db, asset, month_id)
    _ensure_open(month)
    db.delete(month)
    db.commit()
    return _state(db, asset)


@router.post("/months/{month_id}/confirm", response_model=BudgetOut)
def confirm_month(month_id: int, asset: BudgetAsset, db: DB):
    """Zatwierdza (blokuje) miesiąc. Odblokowanie tylko z terminala: make unlock-month."""
    month = _month(db, asset, month_id)
    if month.confirmed_at is None:
        month.confirmed_at = datetime.now(timezone.utc)
        db.commit()
    return _state(db, asset)


# ---------- kwoty ----------

@router.put("/months/{month_id}/cells/{row_id}", response_model=BudgetOut)
def set_cell(month_id: int, row_id: int, data: CellIn, asset: BudgetAsset, db: DB):
    month = _month(db, asset, month_id)
    _ensure_open(month)
    row = _row(db, asset, row_id)
    if row.kind == "separator":
        raise HTTPException(HTTP_422, "Separator nie ma kwot")
    cell = db.scalar(select(BudgetCell).where(BudgetCell.month_id == month.id, BudgetCell.row_id == row.id))
    fields = data.model_fields_set
    amount = _amount(data.amount) if "amount" in fields else (cell.amount if cell else None)
    paid = bool(data.paid) if "paid" in fields else (cell.paid if cell else False)
    if cell is None:
        if amount is not None or paid:
            db.add(BudgetCell(month_id=month.id, row_id=row.id, amount=amount, paid=paid))
    elif amount is None and not paid:
        db.delete(cell)
    else:
        cell.amount, cell.paid = amount, paid
    db.commit()
    db.refresh(month)
    return _state(db, asset)


# ---------- wydatki dodatkowe ----------

@router.post("/months/{month_id}/extras", status_code=201, response_model=BudgetOut)
def add_extra(month_id: int, data: ExtraIn, asset: BudgetAsset, db: DB):
    month = _month(db, asset, month_id)
    _ensure_open(month)
    pos = max((e.position for e in month.extras), default=-1) + 1
    db.add(BudgetExtra(month_id=month.id, position=pos, label=data.label.strip(), amount=_amount(data.amount)))
    db.commit()
    db.refresh(month)
    return _state(db, asset)


def _extra(db: Session, asset: Asset, extra_id: int) -> BudgetExtra:
    e = db.get(BudgetExtra, extra_id)
    if e is None or e.month.asset_id != asset.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono wydatku")
    _ensure_open(e.month)
    return e


@router.put("/extras/{extra_id}", response_model=BudgetOut)
def update_extra(extra_id: int, data: ExtraIn, asset: BudgetAsset, db: DB):
    e = _extra(db, asset, extra_id)
    e.label, e.amount = data.label.strip(), _amount(data.amount)
    db.commit()
    db.refresh(e.month)
    return _state(db, asset)


@router.delete("/extras/{extra_id}", response_model=BudgetOut)
def delete_extra(extra_id: int, asset: BudgetAsset, db: DB):
    e = _extra(db, asset, extra_id)
    month = e.month
    db.delete(e)
    db.commit()
    db.refresh(month)
    return _state(db, asset)
