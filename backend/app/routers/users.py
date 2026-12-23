"""Użytkownicy i to, co widzi gość: udostępnione sekcje informacji właściciela."""

from fastapi import APIRouter
from sqlalchemy import select

from .. import schemas
from ..deps import DB, CurrentUser, Owner
from ..helpers import utc
from ..models import Asset, User

router = APIRouter(prefix="/api", tags=["users"])


@router.get("/shared", response_model=list[schemas.SharedGroup])
def shared_sections(user: CurrentUser, db: DB):
    """Sekcje informacji oznaczone jako udostępnione – tylko tytuł i treść, pogrupowane jak w menu.
    Gość widzi udostępnione sekcje swojego właściciela."""
    owner_id = user.id if user.role == "owner" else user.owner_id
    assets = db.scalars(
        select(Asset).where(Asset.user_id == owner_id).order_by(Asset.position, Asset.id)
    ).all()
    groups: dict[str, schemas.SharedGroup] = {}  # kolejność wstawiania = kolejność w menu
    for a in assets:
        # kategoria w miejscu pierwszej zakładki, jak w menu
        group = groups.setdefault(a.category or f"#{a.id}", schemas.SharedGroup(category=a.category, pages=[]))
        sections = [
            schemas.SharedSection(title=s.get("title", ""), text=s.get("text", ""))
            for s in (a.info_sections or [])
            if s.get("shared")
        ]
        if sections:
            group.pages.append(schemas.SharedPage(name=a.name, sections=sections))
    return [g for g in groups.values() if g.pages]


@router.get("/users", response_model=list[schemas.UserListItem])
def list_users(user: Owner, db: DB):
    """Właściciel widzi siebie i swoich gości."""
    users = db.scalars(
        select(User).where((User.id == user.id) | (User.owner_id == user.id)).order_by(User.id)
    ).all()
    return [
        schemas.UserListItem(
            id=u.id,
            username=u.username,
            role=u.role,
            created_at=utc(u.created_at),
            last_login_at=utc(u.last_login_at),
        )
        for u in users
    ]
