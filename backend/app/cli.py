"""Zarządzanie użytkownikami z linii poleceń.

    python -m app.cli set-password admin
    python -m app.cli create-user jan [--admin]
    python -m app.cli unlock-record 12   # cofa zatwierdzenie rekordu (awaryjnie)
    python -m app.cli unlock-month 5     # cofa zatwierdzenie miesiąca budżetu
    python -m app.cli create-guest jan@example.com --owner admin   # gość: tylko „Udostępnione”
"""

import argparse
import getpass
import sys
from collections.abc import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import Base, SessionLocal, engine
from .models import Asset, BudgetMonth, Record, User
from .security import hash_password, password_problem
from .seed import seed_assets


def _ask_password() -> str:
    pw = getpass.getpass("Nowe hasło: ")
    if pw != getpass.getpass("Powtórz hasło: "):
        sys.exit("Hasła się różnią")
    problem = password_problem(pw)
    if problem:
        sys.exit(problem)
    return pw


def _find_user(db: Session, username: str) -> User | None:
    return db.scalar(select(User).where(User.username == username))


def _ensure_free(db: Session, username: str) -> None:
    if _find_user(db, username) is not None:
        sys.exit(f"Użytkownik '{username}' już istnieje")


def _month_label(ym: str) -> str:
    y, m = ym.split("-")
    return f"{int(m)}.{y}"


def _unlock(db: Session, item: Record | BudgetMonth | None, missing: str, name: Callable) -> None:
    """Cofa zatwierdzenie rekordu albo miesiąca budżetu."""
    if item is None:
        sys.exit(missing)
    if item.confirmed_at is None:
        sys.exit(f"{name(item)} nie jest zatwierdzony")
    item.confirmed_at = None
    db.commit()
    print(f"{name(item)} odblokowany.")


# ---------- komendy ----------

def cmd_set_password(db: Session, args) -> None:
    user = _find_user(db, args.username)
    if user is None:
        sys.exit(f"Brak użytkownika '{args.username}'")
    user.password_hash = hash_password(_ask_password())
    user.token_version += 1  # wyloguj zalogowane sesje
    db.commit()
    print("Hasło zmienione.")


def cmd_create_user(db: Session, args) -> None:
    _ensure_free(db, args.username)
    user = User(username=args.username, password_hash=hash_password(_ask_password()), is_admin=args.admin)
    db.add(user)
    seed_assets(db, user)
    db.commit()
    print(f"Utworzono {'administratora' if args.admin else 'użytkownika'} '{args.username}'.")


def cmd_create_guest(db: Session, args) -> None:
    _ensure_free(db, args.username)
    owner = db.scalar(select(User).where(User.username == args.owner, User.role == "owner"))
    if owner is None:
        sys.exit(f"Brak właściciela '{args.owner}'")
    db.add(User(username=args.username, password_hash=hash_password(_ask_password()), role="guest", owner_id=owner.id))
    db.commit()
    print(f"Utworzono gościa '{args.username}' – widzi tylko zakładkę „Udostępnione” konta '{owner.username}'.")


def cmd_list_users(db: Session, _args) -> None:
    for u in db.scalars(select(User).order_by(User.id)):
        owner = f" (gość konta {db.get(User, u.owner_id).username})" if u.role == "guest" and u.owner_id else ""
        admin = " admin" if u.is_admin else ""
        print(f"  {u.id:>3}  {u.username:<40} {u.role}{admin}{owner}")


def cmd_list_confirmed(db: Session, _args) -> None:
    records = db.scalars(select(Record).where(Record.confirmed_at.is_not(None)).order_by(Record.id)).all()
    if not records:
        print("Brak zatwierdzonych rekordów.")
    for r in records:
        vals = ", ".join(
            f"{k}={v['amount']} {v['unit']}" if isinstance(v, dict) else f"{k}={v}" for k, v in (r.values or {}).items()
        )
        kind = " (wycena)" if r.kind == "snapshot" else ""
        print(f"  {r.id:>5}  [{r.asset.name}{kind}]  {vals}  (zatwierdzono {r.confirmed_at:%Y-%m-%d %H:%M} UTC)")

    months = db.scalars(
        select(BudgetMonth).where(BudgetMonth.confirmed_at.is_not(None)).order_by(BudgetMonth.id)
    ).all()
    if months:
        print(">> Zatwierdzone miesiące budżetu (odblokowanie: make unlock-month ID=<numer>):")
    for m in months:
        name = db.get(Asset, m.asset_id).name
        print(f"  {m.id:>5}  [{name}]  {_month_label(m.month)}  (zatwierdzono {m.confirmed_at:%Y-%m-%d %H:%M} UTC)")


def cmd_unlock_record(db: Session, args) -> None:
    _unlock(db, db.get(Record, args.record_id), f"Brak rekordu {args.record_id}", lambda r: f"Rekord {r.id}")


def cmd_unlock_month(db: Session, args) -> None:
    _unlock(
        db, db.get(BudgetMonth, args.month_id), f"Brak miesiąca o numerze {args.month_id}", lambda m: f"Miesiąc {m.month}"
    )


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="cmd", required=True)

    def command(name: str, func: Callable, help_text: str) -> argparse.ArgumentParser:
        p = sub.add_parser(name, help=help_text)
        p.set_defaults(func=func)
        return p

    command("set-password", cmd_set_password, "Ustaw nowe hasło użytkownika").add_argument("username")
    u = command("create-user", cmd_create_user, "Dodaj użytkownika")
    u.add_argument("username")
    u.add_argument("--admin", action="store_true", help="z uprawnieniami administratora")
    command("unlock-record", cmd_unlock_record, "Cofnij zatwierdzenie rekordu").add_argument("record_id", type=int)
    command("list-confirmed", cmd_list_confirmed, "Pokaż zatwierdzone rekordy i miesiące budżetu")
    g = command("create-guest", cmd_create_guest, "Dodaj gościa – widzi tylko udostępnione sekcje właściciela")
    g.add_argument("username")
    g.add_argument("--owner", default="admin", help="login właściciela, którego udostępnione sekcje zobaczy gość")
    command("list-users", cmd_list_users, "Pokaż użytkowników")
    command("unlock-month", cmd_unlock_month, "Cofnij zatwierdzenie miesiąca budżetu").add_argument(
        "month_id", type=int
    )
    return parser


def main(argv: list[str] | None = None) -> None:
    args = _parser().parse_args(argv)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        args.func(db, args)


if __name__ == "__main__":
    main()
