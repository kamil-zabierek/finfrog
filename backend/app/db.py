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


def migrate() -> None:
    """Proste migracje dla istniejących baz (create_all nie dodaje kolumn)."""
    if not _is_sqlite:
        return
    with engine.begin() as conn:
        ucols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(users)")}
        if ucols and "role" not in ucols:
            conn.exec_driver_sql("ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'owner'")
        if ucols and "last_login_at" not in ucols:
            conn.exec_driver_sql("ALTER TABLE users ADD COLUMN last_login_at DATETIME")
        if ucols and "owner_id" not in ucols:
            conn.exec_driver_sql("ALTER TABLE users ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE")
        cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(assets)")}
        if cols and "valuation" not in cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN valuation VARCHAR(20)")
        if cols and "settings" not in cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN settings JSON")
        if cols and "notes" not in cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN notes TEXT")
        if cols and "category" not in cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN category VARCHAR(50)")
        if cols and "info_sections" not in cols:
            conn.exec_driver_sql("ALTER TABLE assets ADD COLUMN info_sections JSON")
            # dotychczasowa notatka staje się pierwszą sekcją „Informacje”
            for asset_id, notes in conn.exec_driver_sql(
                "SELECT id, notes FROM assets WHERE notes IS NOT NULL AND notes != ''"
            ).fetchall():
                conn.exec_driver_sql(
                    "UPDATE assets SET info_sections = ?, notes = NULL WHERE id = ?",
                    (json.dumps([{"title": "Informacje", "text": notes}], ensure_ascii=False), asset_id),
                )
        cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(records)")}
        if cols and "confirmed_at" not in cols:
            conn.exec_driver_sql("ALTER TABLE records ADD COLUMN confirmed_at DATETIME")
        br_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(budget_rows)")}
        if br_cols and "hidden" not in br_cols:
            conn.exec_driver_sql("ALTER TABLE budget_rows ADD COLUMN hidden BOOLEAN NOT NULL DEFAULT 0")
        bm_cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(budget_months)")}
        if bm_cols and "confirmed_at" not in bm_cols:
            conn.exec_driver_sql("ALTER TABLE budget_months ADD COLUMN confirmed_at DATETIME")
        if cols and "kind" not in cols:
            conn.exec_driver_sql(
                "ALTER TABLE records ADD COLUMN kind VARCHAR(20) NOT NULL DEFAULT 'entry'"
            )


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
