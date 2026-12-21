from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation

from fastapi import Depends, FastAPI, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import budget, schemas
from .db import Base, SessionLocal, engine, get_db, migrate
from .models import Asset, BudgetMonth, Record, User
from .prices import get_gold_price
from .security import (
    DUMMY_HASH,
    create_token,
    get_current_user,
    get_owner_user,
    hash_password,
    password_problem,
    verify_password,
)
from .seed import bootstrap
from .units import MASS_UNITS, convert_mass, fmt_decimal, parse_decimal, read_mass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(engine)
    migrate()
    with SessionLocal() as db:
        bootstrap(db)
    yield


app = FastAPI(
    title="FinFrog API",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
app.include_router(budget.router)


# ---------- pomocnicze ----------

def _asset_out(a: Asset) -> schemas.AssetOut:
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


def _get_asset(db: Session, user: User, asset_id: int) -> Asset:
    asset = db.get(Asset, asset_id)
    if asset is None or asset.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono zakładki")
    return asset


def _get_record(db: Session, asset: Asset, record_id: int) -> Record:
    record = db.get(Record, record_id)
    if record is None or record.asset_id != asset.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono rekordu")
    return record


def _ensure_editable(record: Record) -> None:
    if record.confirmed_at is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Rekord jest zatwierdzony – nie można go edytować ani usunąć"
        )


def _clean_values(fields: list[dict], values: dict) -> dict:
    """Waliduje i normalizuje wartości rekordu wg definicji pól zakładki."""
    out: dict = {}
    errors: list[str] = []
    for f in fields:
        key, label = f["key"], f["label"]
        if f["type"] in ("total", "difference"):
            continue  # pole wyliczane – nie zapisujemy
        raw = values.get(key)
        if isinstance(raw, dict) and f["type"] == "mass" and str(raw.get("amount") or "").strip() == "":
            raw = None
        if raw is None or (isinstance(raw, str) and raw.strip() == ""):
            if f.get("required", True):
                errors.append(f"Pole „{label}” jest wymagane")
            continue
        try:
            if f["type"] == "number":
                out[key] = fmt_decimal(parse_decimal(raw))
            elif f["type"] == "mass":
                if isinstance(raw, dict):
                    amount, unit = raw.get("amount"), raw.get("unit") or f.get("unit")
                else:
                    amount, unit = raw, f.get("unit")
                if unit not in MASS_UNITS or isinstance(amount, (dict, list)):
                    raise ValueError
                out[key] = {"amount": fmt_decimal(parse_decimal(amount)), "unit": unit}
            elif f["type"] == "date":
                out[key] = date.fromisoformat(str(raw)).isoformat()
            elif f["type"] == "month":
                y, m = str(raw).strip().split("-")
                if not (1900 <= int(y) <= 2200 and 1 <= int(m) <= 12):
                    raise ValueError
                out[key] = f"{int(y):04d}-{int(m):02d}"
            elif f["type"] == "year":
                year = int(str(raw).strip())
                if not 1900 <= year <= 2200:
                    raise ValueError
                out[key] = str(year)
            else:
                text = str(raw).strip()
                if len(text) > 500:
                    raise ValueError
                out[key] = text
        except (InvalidOperation, ValueError):
            errors.append(f"Pole „{label}” ma nieprawidłową wartość")
    if errors:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "; ".join(errors))
    return out


# Stałe pola wyceny portfela (rekordy kind="snapshot")
SNAPSHOT_FIELDS = [
    {"key": "data", "label": "Data", "type": "date", "required": True, "sum": False},
    {"key": "wartosc", "label": "Wartość portfela", "type": "number", "required": True, "sum": False},
]


def _fields_for(asset: Asset, kind: str) -> list[dict]:
    return SNAPSHOT_FIELDS if kind == "snapshot" else asset.fields


def _computed(fields: list[dict], values: dict) -> dict[str, str]:
    """Wartości wyliczane: masa w jednostce docelowej, suma pól liczbowych (typ „total”),
    różnica: pierwsze pole liczbowe minus pozostałe (typ „difference”)."""
    out: dict[str, str] = {}
    for f in fields:
        if f["type"] == "difference":
            nums = []
            for g in fields:
                if g["type"] == "number":
                    try:
                        nums.append(Decimal(str(values.get(g["key"]) or 0)))
                    except InvalidOperation:
                        nums.append(Decimal(0))
            if nums:
                out[f["key"]] = fmt_decimal(nums[0] - sum(nums[1:], Decimal(0)))
            continue
        if f["type"] == "total":
            total = Decimal(0)
            for g in fields:
                if g["type"] == "number" and values.get(g["key"]) not in (None, ""):
                    try:
                        total += Decimal(str(values[g["key"]]))
                    except InvalidOperation:
                        pass
            out[f["key"]] = fmt_decimal(total)
            continue
        if f["type"] != "mass":
            continue
        mass = read_mass(f, values.get(f["key"]))
        if mass is not None:
            out[f["key"]] = fmt_decimal(convert_mass(*mass, f.get("convert_to") or "g"))
    return out


def _utc(dt: datetime | None) -> datetime | None:
    # SQLite zwraca czas bez strefy – zapisujemy zawsze w UTC
    return dt.replace(tzinfo=dt.tzinfo or timezone.utc) if dt else None


def _record_out(asset: Asset, r: Record) -> schemas.RecordOut:
    values = r.values or {}
    return schemas.RecordOut(
        id=r.id,
        values=values,
        computed=_computed(_fields_for(asset, r.kind), values),
        created_at=_utc(r.created_at),
        updated_at=_utc(r.updated_at),
        confirmed_at=_utc(r.confirmed_at),
    )


# ---------- auth ----------

@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/auth/login", response_model=schemas.TokenOut)
def login(data: schemas.LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.username == data.username.strip()))
    ok = verify_password(data.password, user.password_hash if user else DUMMY_HASH)
    if user is None or not ok:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Nieprawidłowy login lub hasło")
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    return schemas.TokenOut(access_token=create_token(user))


@app.get("/api/auth/me", response_model=schemas.UserOut)
def me(user: User = Depends(get_current_user)):
    return schemas.UserOut(id=user.id, username=user.username, role=user.role)


@app.post("/api/auth/password", response_model=schemas.TokenOut)
def change_password(
    data: schemas.PasswordChangeIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Obecne hasło jest nieprawidłowe")
    problem = password_problem(data.new_password)
    if problem:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, problem)
    user.password_hash = hash_password(data.new_password)
    user.token_version += 1  # wyloguj pozostałe sesje
    db.commit()
    return schemas.TokenOut(access_token=create_token(user))


# ---------- zakładki ----------

@app.get("/api/assets", response_model=list[schemas.AssetOut])
def list_assets(user: User = Depends(get_owner_user), db: Session = Depends(get_db)):
    assets = db.scalars(
        select(Asset).where(Asset.user_id == user.id).order_by(Asset.position, Asset.id)
    )
    return [_asset_out(a) for a in assets]


@app.post("/api/assets", response_model=schemas.AssetOut, status_code=201)
def create_asset(
    data: schemas.AssetIn,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    max_pos = db.scalar(select(func.max(Asset.position)).where(Asset.user_id == user.id))
    asset = Asset(
        user_id=user.id,
        name=data.name.strip(),
        position=(max_pos + 1) if max_pos is not None else 0,
        fields=[f.model_dump() for f in data.fields],
        valuation=data.valuation,
        settings=data.settings,
        info_sections=[s.model_dump() for s in data.info_sections] if data.info_sections else None,
        category=(data.category or "").strip() or None,
    )
    db.add(asset)
    db.commit()
    return _asset_out(asset)


# Musi być przed /api/assets/{asset_id}
@app.put("/api/assets/order", status_code=204)
def reorder_assets(
    data: schemas.AssetOrderIn,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    assets = {a.id: a for a in db.scalars(select(Asset).where(Asset.user_id == user.id))}
    if set(data.ids) != set(assets) or len(data.ids) != len(assets):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Lista zakładek się nie zgadza")
    for pos, asset_id in enumerate(data.ids):
        assets[asset_id].position = pos
    db.commit()
    return Response(status_code=204)


@app.put("/api/assets/{asset_id}", response_model=schemas.AssetOut)
def update_asset(
    asset_id: int,
    data: schemas.AssetIn,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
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
    return _asset_out(asset)


@app.delete("/api/assets/{asset_id}", status_code=204)
def delete_asset(
    asset_id: int,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
    confirmed = db.scalar(
        select(func.count())
        .select_from(Record)
        .where(Record.asset_id == asset.id, Record.confirmed_at.is_not(None))
    )
    if confirmed:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Zakładka ma zatwierdzone rekordy ({confirmed}) – nie można jej usunąć",
        )
    locked_months = db.scalar(
        select(func.count())
        .select_from(BudgetMonth)
        .where(BudgetMonth.asset_id == asset.id, BudgetMonth.confirmed_at.is_not(None))
    )
    if locked_months:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Zakładka ma zatwierdzone miesiące ({locked_months}) – nie można jej usunąć",
        )
    db.delete(asset)
    db.commit()
    return Response(status_code=204)


# ---------- rekordy ----------

@app.get("/api/assets/{asset_id}/records", response_model=schemas.RecordsOut)
def list_records(
    asset_id: int,
    kind: schemas.RecordKind = Query("entry"),
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
    fields = _fields_for(asset, kind)
    records = list(
        db.scalars(select(Record).where(Record.asset_id == asset.id, Record.kind == kind))
    )

    # Najnowsze na górze – wg pierwszego pola typu data, potem wg kolejności dodania
    date_key = next((f["key"] for f in fields if f["type"] in ("date", "month", "year")), None)
    records.sort(
        key=lambda r: ((r.values or {}).get(date_key) or "" if date_key else "", r.id),
        reverse=True,
    )

    out = [_record_out(asset, r) for r in records]

    # Sumy kolumn; dla masy – suma wartości przeliczonych (klucz pola = kolumna wyliczana)
    totals: dict[str, str] = {}
    for f in fields:
        if f["type"] not in ("number", "mass", "total", "difference") or not f.get("sum"):
            continue
        total = Decimal(0)
        for r, ro in zip(records, out):
            computed = f["type"] in ("mass", "total", "difference")
            raw = ro.computed.get(f["key"]) if computed else (r.values or {}).get(f["key"])
            try:
                total += Decimal(str(raw or 0))
            except InvalidOperation:
                pass  # np. po zmianie typu pola z tekstu na liczbę
        totals[f["key"]] = fmt_decimal(total)

    return schemas.RecordsOut(records=out, totals=totals)


@app.post("/api/assets/{asset_id}/records", response_model=schemas.RecordOut, status_code=201)
def create_record(
    asset_id: int,
    data: schemas.RecordIn,
    kind: schemas.RecordKind = Query("entry"),
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
    if kind == "snapshot" and asset.valuation != "manual":
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Wyceny portfela wymagają w konfiguracji zakładki wyceny „ręcznej”",
        )
    record = Record(
        asset_id=asset.id, kind=kind, values=_clean_values(_fields_for(asset, kind), data.values)
    )
    db.add(record)
    db.commit()
    return _record_out(asset, record)


@app.put("/api/assets/{asset_id}/records/{record_id}", response_model=schemas.RecordOut)
def update_record(
    asset_id: int,
    record_id: int,
    data: schemas.RecordIn,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
    record = _get_record(db, asset, record_id)
    _ensure_editable(record)
    record.values = _clean_values(_fields_for(asset, record.kind), data.values)
    db.commit()
    return _record_out(asset, record)


@app.delete("/api/assets/{asset_id}/records/{record_id}", status_code=204)
def delete_record(
    asset_id: int,
    record_id: int,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
    record = _get_record(db, asset, record_id)
    _ensure_editable(record)
    db.delete(record)
    db.commit()
    return Response(status_code=204)


@app.post("/api/assets/{asset_id}/records/{record_id}/confirm", response_model=schemas.RecordOut)
def confirm_record(
    asset_id: int,
    record_id: int,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
    record = _get_record(db, asset, record_id)
    if record.confirmed_at is None:
        record.confirmed_at = datetime.now(timezone.utc)
        db.commit()
    return _record_out(asset, record)


# ---------- kursy i wycena ----------

def _gold_price_out(db: Session) -> schemas.GoldPriceOut:
    price, warning = get_gold_price(db)
    if price is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Kurs złota z NBP jest chwilowo niedostępny")
    return schemas.GoldPriceOut(date=price.day, price_per_gram=price.price_per_gram, warning=warning)


@app.get("/api/prices/gold", response_model=schemas.GoldPriceOut)
def gold_price(user: User = Depends(get_owner_user), db: Session = Depends(get_db)):
    return _gold_price_out(db)


@app.get("/api/assets/{asset_id}/valuation", response_model=schemas.ValuationOut)
def asset_valuation(
    asset_id: int,
    user: User = Depends(get_owner_user),
    db: Session = Depends(get_db),
):
    asset = _get_asset(db, user, asset_id)
    if asset.valuation != "gold":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ta zakładka nie ma wyceny rynkowej")

    # Masa z pierwszego pola typu „Masa”, przeliczona na gramy
    mass_field = next((f for f in asset.fields if f["type"] == "mass"), None)
    grams = Decimal(0)
    if mass_field is not None:
        for r in db.scalars(
            select(Record).where(Record.asset_id == asset.id, Record.kind == "entry")
        ):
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


# ---------- udostępnione sekcje (właściciel i gość) ----------

@app.get("/api/shared", response_model=list[schemas.SharedGroup])
def shared_sections(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Sekcje informacji oznaczone jako udostępnione – tylko tytuł i treść, pogrupowane jak w menu.
    Gość widzi udostępnione sekcje swojego właściciela."""
    owner_id = user.id if user.role == "owner" else user.owner_id
    assets = db.scalars(
        select(Asset).where(Asset.user_id == owner_id).order_by(Asset.position, Asset.id)
    ).all()
    order: list[str] = []
    groups: dict[str, schemas.SharedGroup] = {}
    for a in assets:
        key = a.category or f"#{a.id}"
        if key not in groups:  # kategoria w miejscu pierwszej zakładki, jak w menu
            order.append(key)
            groups[key] = schemas.SharedGroup(category=a.category, pages=[])
        sections = [
            schemas.SharedSection(title=s.get("title", ""), text=s.get("text", ""))
            for s in (a.info_sections or [])
            if s.get("shared")
        ]
        if sections:
            groups[key].pages.append(schemas.SharedPage(name=a.name, sections=sections))
    return [groups[k] for k in order if groups[k].pages]


# ---------- użytkownicy (tylko właściciel) ----------

@app.get("/api/users", response_model=list[schemas.UserListItem])
def list_users(user: User = Depends(get_owner_user), db: Session = Depends(get_db)):
    """Właściciel widzi siebie i swoich gości."""
    users = db.scalars(
        select(User).where((User.id == user.id) | (User.owner_id == user.id)).order_by(User.id)
    ).all()
    return [
        schemas.UserListItem(
            id=u.id,
            username=u.username,
            role=u.role,
            created_at=_utc(u.created_at),
            last_login_at=_utc(u.last_login_at),
        )
        for u in users
    ]
