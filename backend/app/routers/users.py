"""Użytkownicy i to, co widzi gość: udostępnione sekcje informacji właściciela."""

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import schemas
from ..deps import DB, Admin, CurrentUser, Owner
from ..helpers import HTTP_422, utc
from ..models import Asset, User
from ..security import hash_password, password_problem
from ..seed import seed_assets

MAX_USERNAME_LEN = 64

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


def _list_item(u: User, owners: dict[int, str]) -> schemas.UserListItem:
    return schemas.UserListItem(
        id=u.id,
        username=u.username,
        role=u.role,
        is_admin=u.is_admin,
        owner_id=u.owner_id,
        owner_username=owners.get(u.owner_id) if u.owner_id else None,
        created_at=utc(u.created_at),
        last_login_at=utc(u.last_login_at),
    )


def _owner_names(db: Session) -> dict[int, str]:
    return dict(db.execute(select(User.id, User.username).where(User.role == "owner")).all())


def _check_password(password: str) -> None:
    problem = password_problem(password)
    if problem:
        raise HTTPException(HTTP_422, problem)


def _other_user(user_id: int, admin: User, db: Session, own_action: str) -> User:
    """Konto z adresu – inne niż własne konto administratora."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Nie znaleziono użytkownika")
    if target.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, own_action)
    return target


@router.get("/users", response_model=list[schemas.UserListItem])
def list_users(user: Owner, db: DB):
    """Administrator widzi wszystkie konta, pozostali właściciele – siebie i swoich gości."""
    query = select(User).order_by(User.id)
    if not user.is_admin:
        query = query.where((User.id == user.id) | (User.owner_id == user.id))
    owners = _owner_names(db)
    return [_list_item(u, owners) for u in db.scalars(query)]


@router.post("/users", response_model=schemas.UserListItem, status_code=status.HTTP_201_CREATED)
def create_user(data: schemas.UserCreateIn, _admin: Admin, db: DB):
    username = data.username.strip()
    if not username:
        raise HTTPException(HTTP_422, "Podaj login")
    if len(username) > MAX_USERNAME_LEN:
        raise HTTPException(HTTP_422, f"Login może mieć najwyżej {MAX_USERNAME_LEN} znaków")
    if db.scalar(select(User.id).where(User.username == username)) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Użytkownik „{username}” już istnieje")
    _check_password(data.password)

    user = User(username=username, password_hash=hash_password(data.password), role=data.role)
    if data.role == "guest":
        owner = db.get(User, data.owner_id) if data.owner_id is not None else None
        if owner is None or owner.role != "owner":
            raise HTTPException(HTTP_422, "Wybierz właściciela, którego udostępnione sekcje zobaczy gość")
        user.owner_id = owner.id
    else:
        user.is_admin = data.is_admin
    db.add(user)
    if data.role == "owner":
        seed_assets(db, user)
    db.commit()
    return _list_item(user, _owner_names(db))


@router.patch("/users/{user_id}", response_model=schemas.UserListItem)
def update_user(user_id: int, data: schemas.UserUpdateIn, admin: Admin, db: DB):
    target = _other_user(user_id, admin, db, "Nie możesz zmienić własnych uprawnień administratora")
    if data.is_admin and target.role != "owner":
        raise HTTPException(HTTP_422, "Administratorem może być tylko konto właściciela")
    target.is_admin = data.is_admin
    db.commit()
    return _list_item(target, _owner_names(db))


@router.put("/users/{user_id}/password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(user_id: int, data: schemas.PasswordResetIn, admin: Admin, db: DB):
    target = _other_user(user_id, admin, db, "Własne hasło zmień przyciskiem „Zmień hasło”")
    _check_password(data.password)
    target.password_hash = hash_password(data.password)
    target.token_version += 1  # wyloguj zalogowane sesje tego konta
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int, admin: Admin, db: DB):
    """Usunięcie właściciela usuwa też jego zakładki, dane i gości."""
    target = _other_user(user_id, admin, db, "Nie możesz usunąć własnego konta")
    for guest in db.scalars(select(User).where(User.owner_id == target.id)):
        db.delete(guest)
    db.flush()  # goście przed właścicielem – inaczej kaskada klucza obcego usunie ich wcześniej
    db.delete(target)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
