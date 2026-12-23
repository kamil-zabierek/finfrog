from contextlib import asynccontextmanager

from fastapi import FastAPI

from .db import Base, SessionLocal, engine, migrate
from .routers import assets, auth, budget, prices, records, users
from .seed import bootstrap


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

for module in (auth, assets, records, prices, budget, users):
    app.include_router(module.router)
