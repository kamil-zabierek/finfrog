"""Migracje starej bazy SQLite: create_all nie dodaje kolumn do istniejących tabel."""

import json

import pytest
from sqlalchemy import inspect

from app.db import Base, engine, migrate

# Najstarszy schemat (sprzed migracji): tylko podstawowe kolumny
OLD_SCHEMA = [
    "CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(64) UNIQUE, password_hash VARCHAR(128),"
    " token_version INTEGER, created_at DATETIME)",
    "CREATE TABLE assets (id INTEGER PRIMARY KEY, user_id INTEGER, name VARCHAR(100), position INTEGER,"
    " fields JSON, notes TEXT, created_at DATETIME)",
    "CREATE TABLE records (id INTEGER PRIMARY KEY, asset_id INTEGER, \"values\" JSON,"
    " created_at DATETIME, updated_at DATETIME)",
    "CREATE TABLE budget_rows (id INTEGER PRIMARY KEY, asset_id INTEGER, position INTEGER,"
    " label VARCHAR(100), note VARCHAR(200), kind VARCHAR(20))",
    "CREATE TABLE budget_months (id INTEGER PRIMARY KEY, asset_id INTEGER, month VARCHAR(7),"
    " hidden BOOLEAN, created_at DATETIME)",
]
MIGRATED = ["users", "assets", "records", "budget_rows", "budget_months"]


@pytest.fixture
def old_db():
    Base.metadata.drop_all(engine)
    with engine.begin() as conn:
        for ddl in OLD_SCHEMA:
            conn.exec_driver_sql(ddl)
        conn.exec_driver_sql("INSERT INTO users (id, username, password_hash, token_version) VALUES (1, 'a', 'x', 0)")
        conn.exec_driver_sql(
            "INSERT INTO assets (id, user_id, name, position, fields, notes) VALUES"
            " (1, 1, 'Z notatką', 0, '[]', 'nr polisy: 123'), (2, 1, 'Bez', 1, '[]', '')"
        )
        conn.exec_driver_sql("INSERT INTO records (id, asset_id, \"values\") VALUES (1, 1, '{}')")
    yield
    Base.metadata.drop_all(engine)


def _columns(table):
    return {c["name"] for c in inspect(engine).get_columns(table)}


def test_old_db_gets_all_model_columns(old_db):
    migrate()
    for table in MIGRATED:
        assert _columns(table) == {c.name for c in Base.metadata.tables[table].columns}, table


def test_defaults_and_notes_moved_to_sections(old_db):
    migrate()
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT role FROM users").scalar() == "owner"
        assert conn.exec_driver_sql("SELECT is_admin FROM users").scalar() == 1  # pierwszy właściciel
        assert conn.exec_driver_sql("SELECT kind FROM records").scalar() == "entry"
        rows = conn.exec_driver_sql("SELECT id, notes, info_sections FROM assets ORDER BY id").fetchall()
    assert rows[0][1] is None
    assert json.loads(rows[0][2]) == [{"title": "Informacje", "text": "nr polisy: 123"}]
    assert rows[1][2] is None  # pusta notatka – bez sekcji


def test_migrate_is_idempotent(old_db):
    migrate()
    migrate()
    assert "info_sections" in _columns("assets")


def test_missing_tables_are_skipped():
    Base.metadata.drop_all(engine)
    migrate()  # pusta baza – nic do zrobienia, bez błędów
    assert inspect(engine).get_table_names() == []
