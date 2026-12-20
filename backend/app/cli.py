"""Zarządzanie użytkownikami z linii poleceń.

    python -m app.cli set-password admin
    python -m app.cli create-user jan
    python -m app.cli unlock-record 12   # cofa zatwierdzenie rekordu (awaryjnie)
    python -m app.cli unlock-month 5     # cofa zatwierdzenie miesiąca budżetu
    python -m app.cli create-guest jan@example.com --owner admin   # gość: tylko „Udostępnione”
"""

import argparse
import getpass
import sys

from sqlalchemy import select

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


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("set-password", help="Ustaw nowe hasło użytkownika").add_argument("username")
    sub.add_parser("create-user", help="Dodaj użytkownika").add_argument("username")
    sub.add_parser("unlock-record", help="Cofnij zatwierdzenie rekordu").add_argument("record_id", type=int)
    sub.add_parser("list-confirmed", help="Pokaż zatwierdzone rekordy i miesiące budżetu")
    g = sub.add_parser("create-guest", help="Dodaj gościa – widzi tylko udostępnione sekcje właściciela")
    g.add_argument("username")
    g.add_argument("--owner", default="admin", help="login właściciela, którego udostępnione sekcje zobaczy gość")
    sub.add_parser("list-users", help="Pokaż użytkowników")
    sub.add_parser("unlock-month", help="Cofnij zatwierdzenie miesiąca budżetu").add_argument("month_id", type=int)
    args = parser.parse_args()

    Base.metadata.create_all(engine)
    if args.cmd == "list-users":
        with SessionLocal() as db:
            for u in db.scalars(select(User).order_by(User.id)):
                owner = f" (gość konta {db.get(User, u.owner_id).username})" if u.role == "guest" and u.owner_id else ""
                print(f"  {u.id:>3}  {u.username:<40} {u.role}{owner}")
        return
    if args.cmd == "create-guest":
        with SessionLocal() as db:
            if db.scalar(select(User).where(User.username == args.username)):
                sys.exit(f"Użytkownik '{args.username}' już istnieje")
            owner = db.scalar(select(User).where(User.username == args.owner, User.role == "owner"))
            if owner is None:
                sys.exit(f"Brak właściciela '{args.owner}'")
            user = User(username=args.username, password_hash=hash_password(_ask_password()), role="guest", owner_id=owner.id)
            db.add(user)
            db.commit()
            print(f"Utworzono gościa '{args.username}' – widzi tylko zakładkę „Udostępnione” konta '{owner.username}'.")
        return
    if args.cmd == "list-confirmed":
        with SessionLocal() as db:
            records = db.scalars(
                select(Record).where(Record.confirmed_at.is_not(None)).order_by(Record.id)
            ).all()
            if not records:
                print("Brak zatwierdzonych rekordów.")
            for r in records:
                vals = ", ".join(
                    f"{k}={v['amount']} {v['unit']}" if isinstance(v, dict) else f"{k}={v}"
                    for k, v in (r.values or {}).items()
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
                    y, mm = m.month.split("-")
                    print(f"  {m.id:>5}  [{name}]  {int(mm)}.{y}  (zatwierdzono {m.confirmed_at:%Y-%m-%d %H:%M} UTC)")
        return
    if args.cmd == "unlock-month":
        with SessionLocal() as db:
            m = db.get(BudgetMonth, args.month_id)
            if m is None:
                sys.exit(f"Brak miesiąca o numerze {args.month_id}")
            if m.confirmed_at is None:
                sys.exit(f"Miesiąc {m.month} nie jest zatwierdzony")
            m.confirmed_at = None
            db.commit()
            print(f"Miesiąc {m.month} odblokowany.")
        return
    if args.cmd == "unlock-record":
        with SessionLocal() as db:
            record = db.get(Record, args.record_id)
            if record is None:
                sys.exit(f"Brak rekordu {args.record_id}")
            if record.confirmed_at is None:
                sys.exit(f"Rekord {args.record_id} nie jest zatwierdzony")
            record.confirmed_at = None
            db.commit()
            print(f"Rekord {args.record_id} odblokowany.")
        return
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.username == args.username))
        if args.cmd == "set-password":
            if user is None:
                sys.exit(f"Brak użytkownika '{args.username}'")
            user.password_hash = hash_password(_ask_password())
            user.token_version += 1
            db.commit()
            print("Hasło zmienione.")
        else:
            if user is not None:
                sys.exit(f"Użytkownik '{args.username}' już istnieje")
            user = User(username=args.username, password_hash=hash_password(_ask_password()))
            db.add(user)
            seed_assets(db, user)
            db.commit()
            print(f"Utworzono użytkownika '{args.username}'.")


if __name__ == "__main__":
    main()
