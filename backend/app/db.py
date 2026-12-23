import json
import os

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:////data/finfrog.db")

_is_sqlite = DATABASE_URL.startswith("sqlite")
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if _is_sqlite else {},
)

if _is_sqlite:

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


# Kolumny dodane po pierwszej wersji schematu: (tabela, kolumna, definicja SQL).
# Dodawane w tej kolejności, gdy tabela istnieje, a kolumny jeszcze nie ma.
ADDED_COLUMNS = [
    ("users", "role", "VARCHAR(20) NOT NULL DEFAULT 'owner'"),
    ("users", "last_login_at", "DATETIME"),
    ("users", "owner_id", "INTEGER REFERENCES users(id) ON DELETE CASCADE"),
    ("assets", "valuation", "VARCHAR(20)"),
    ("assets", "settings", "JSON"),
    ("assets", "notes", "TEXT"),
    ("assets", "category", "VARCHAR(50)"),
    ("assets", "info_sections", "JSON"),
    ("records", "confirmed_at", "DATETIME"),
    ("records", "kind", "VARCHAR(20) NOT NULL DEFAULT 'entry'"),
    ("budget_rows", "hidden", "BOOLEAN NOT NULL DEFAULT 0"),
    ("budget_months", "confirmed_at", "DATETIME"),
    ("users", "is_admin", "BOOLEAN NOT NULL DEFAULT 0"),
]


def _notes_to_info_sections(conn) -> None:
    """Dotychczasowa notatka staje się pierwszą sekcją „Informacje”."""
    rows = conn.exec_driver_sql("SELECT id, notes FROM assets WHERE notes IS NOT NULL AND notes != ''").fetchall()
    for asset_id, notes in rows:
        conn.exec_driver_sql(
            "UPDATE assets SET info_sections = ?, notes = NULL WHERE id = ?",
            (json.dumps([{"title": "Informacje", "text": notes}], ensure_ascii=False), asset_id),
        )


def _first_owner_admin(conn) -> None:
    """Pierwszy właściciel (konto z bootstrapu) zostaje administratorem."""
    conn.exec_driver_sql(
        "UPDATE users SET is_admin = 1 WHERE id = (SELECT MIN(id) FROM users WHERE role = 'owner')"
    )


# Przenoszenie danych zaraz po dodaniu danej kolumny
AFTER_ADD = {
    ("assets", "info_sections"): _notes_to_info_sections,
    ("users", "is_admin"): _first_owner_admin,
}


def migrate() -> None:
    """Proste migracje dla istniejących baz (create_all nie dodaje kolumn)."""
    if not _is_sqlite:
        return
    with engine.begin() as conn:
        existing: dict[str, set[str]] = {}
        for table, column, ddl in ADDED_COLUMNS:
            if table not in existing:
                existing[table] = {row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})")}
            cols = existing[table]
            if not cols or column in cols:  # brak tabeli (utworzy ją create_all) albo kolumna już jest
                continue
            conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")
            cols.add(column)
            if (table, column) in AFTER_ADD:
                AFTER_ADD[table, column](conn)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
