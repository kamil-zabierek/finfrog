from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True)
    password_hash: Mapped[str] = mapped_column(String(128))
    # Zwiększane przy zmianie hasła – unieważnia wcześniej wydane tokeny
    token_version: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # "owner" – pełny dostęp do własnych danych; "guest" – tylko podgląd udostępnionych sekcji właściciela
    role: Mapped[str] = mapped_column(String(20), default="owner", server_default="owner")
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Administrator zarządza wszystkimi kontami (tylko konto właściciela)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")

    assets: Mapped[list["Asset"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Asset(Base):
    """Zakładka (aktywo) z konfigurowalną listą pól."""

    __tablename__ = "assets"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    position: Mapped[int] = mapped_column(Integer, default=0)
    # Lista definicji pól: [{"key", "label", "type", "required", "sum", ...}]
    fields: Mapped[list] = mapped_column(JSON, default=list)
    # Wycena rynkowa zakładki: None albo "gold" (kurs złota z NBP × masa)
    valuation: Mapped[str | None] = mapped_column(String(20), nullable=True, default=None)
    # Ustawienia zależne od typu zakładki, np. dane kredytu
    settings: Mapped[dict | None] = mapped_column(JSON, nullable=True, default=None)
    # (przestarzałe) pojedyncza notatka – przeniesiona do info_sections przy migracji
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    # Sekcje informacji na górze zakładki: [{"title": "...", "text": "..."}]
    info_sections: Mapped[list | None] = mapped_column(JSON, nullable=True, default=None)
    # Kategoria w menu (np. „Oszczędności”) – zakładki z tą samą kategorią tworzą rozwijane menu
    category: Mapped[str | None] = mapped_column(String(50), nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    user: Mapped[User] = relationship(back_populates="assets")
    records: Mapped[list["Record"]] = relationship(
        back_populates="asset", cascade="all, delete-orphan"
    )


class Record(Base):
    __tablename__ = "records"

    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(
        ForeignKey("assets.id", ondelete="CASCADE"), index=True
    )
    # Wartości pól, klucz = FieldDef.key. Liczby trzymane jako tekst (Decimal), daty jako ISO.
    values: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )
    # "entry" – zwykły rekord zakładki (np. wpłata); "snapshot" – wycena portfela na dzień
    kind: Mapped[str] = mapped_column(String(20), default="entry", server_default="entry", index=True)
    # Zatwierdzony rekord jest zablokowany: nie da się go edytować ani usunąć
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    asset: Mapped[Asset] = relationship(back_populates="records")


class GoldPrice(Base):
    """Kurs złota NBP: cena 1 g (próba 1000) w PLN, jeden wiersz na dzień notowania."""

    __tablename__ = "gold_prices"

    day: Mapped[date] = mapped_column("date", Date, primary_key=True)
    price_per_gram: Mapped[str] = mapped_column(String(32))
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# ---------- budżet miesięczny (zakładka typu „budget”) ----------


class BudgetRow(Base):
    """Pozycja budżetu (wiersz): przychód, wydatek, informacyjna (bez sum) albo separator grupy."""

    __tablename__ = "budget_rows"

    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    label: Mapped[str] = mapped_column(String(100), default="")
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)  # np. numer konta
    kind: Mapped[str] = mapped_column(String(20), default="expense")  # income|expense|info|separator
    # Ukryta pozycja nie jest pokazywana, ale nadal liczy się do sum
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)

    cells: Mapped[list["BudgetCell"]] = relationship(back_populates="row", cascade="all, delete-orphan")


class BudgetMonth(Base):
    __tablename__ = "budget_months"
    __table_args__ = (UniqueConstraint("asset_id", "month"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), index=True)
    month: Mapped[str] = mapped_column(String(7))  # RRRR-MM
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # Zatwierdzony miesiąc jest zablokowany: nie da się zmienić kwot ani go usunąć
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    cells: Mapped[list["BudgetCell"]] = relationship(back_populates="month", cascade="all, delete-orphan")
    extras: Mapped[list["BudgetExtra"]] = relationship(
        back_populates="month", cascade="all, delete-orphan", order_by="BudgetExtra.position"
    )


class BudgetCell(Base):
    """Kwota pozycji w danym miesiącu + znacznik „zapłacone”."""

    __tablename__ = "budget_cells"
    __table_args__ = (UniqueConstraint("month_id", "row_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    month_id: Mapped[int] = mapped_column(ForeignKey("budget_months.id", ondelete="CASCADE"), index=True)
    row_id: Mapped[int] = mapped_column(ForeignKey("budget_rows.id", ondelete="CASCADE"), index=True)
    amount: Mapped[str | None] = mapped_column(String(32), nullable=True)
    paid: Mapped[bool] = mapped_column(Boolean, default=False)

    month: Mapped[BudgetMonth] = relationship(back_populates="cells")
    row: Mapped[BudgetRow] = relationship(back_populates="cells")


class BudgetExtra(Base):
    """Wydatek dodatkowy w miesiącu (sekcja „DODATKOWE”): opis + kwota."""

    __tablename__ = "budget_extras"

    id: Mapped[int] = mapped_column(primary_key=True)
    month_id: Mapped[int] = mapped_column(ForeignKey("budget_months.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    label: Mapped[str] = mapped_column(String(200), default="")
    amount: Mapped[str | None] = mapped_column(String(32), nullable=True)

    month: Mapped[BudgetMonth] = relationship(back_populates="extras")
