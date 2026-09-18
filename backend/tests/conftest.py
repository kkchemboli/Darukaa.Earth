import asyncio
import os

os.environ["SKIP_DB_INIT"] = "1"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from database import get_db
from main import create_app
from models import Base, Project, User

TEST_DB_URL = "sqlite+aiosqlite:///:memory:"


def _run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


async def _create_tables(conn):
    # Geometry columns need SpatiaLite/PostGIS DDL that stock SQLite lacks,
    # so create the spatial table as a plain-TEXT stand-in. SQLite tests
    # never insert boundaries; project routes only COUNT() sites.
    await conn.run_sync(
        Base.metadata.create_all, tables=[User.__table__, Project.__table__]
    )
    await conn.execute(
        text("""
        CREATE TABLE IF NOT EXISTS sites (
            id CHAR(32) NOT NULL,
            project_id CHAR(32) NOT NULL REFERENCES projects (id)
                ON DELETE CASCADE,
            name VARCHAR(255) NOT NULL,
            boundary TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
            PRIMARY KEY (id),
            CONSTRAINT uq_sites_project_name UNIQUE (project_id, name)
        )
        """)
    )
    await conn.execute(
        text("CREATE INDEX IF NOT EXISTS ix_sites_project_id ON sites (project_id)")
    )
    await conn.execute(
        text("""
        CREATE TABLE IF NOT EXISTS site_analytics_cache (
            site_id CHAR(32) NOT NULL REFERENCES sites (id)
                ON DELETE CASCADE,
            boundary_hash VARCHAR(64) NOT NULL,
            payload TEXT NOT NULL,
            computed_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
            PRIMARY KEY (site_id)
        )
        """)
    )


async def _drop_tables(conn):
    await conn.execute(text("DROP TABLE IF EXISTS site_analytics_cache"))
    await conn.execute(text("DROP TABLE IF EXISTS sites"))
    await conn.run_sync(
        Base.metadata.drop_all, tables=[Project.__table__, User.__table__]
    )


@pytest.fixture()
def client():
    engine = create_async_engine(
        TEST_DB_URL,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestSession = async_sessionmaker(engine, expire_on_commit=False)

    async def _init():
        async with engine.begin() as conn:
            await _create_tables(conn)

    _run(_init())

    async def override_get_db():
        async with TestSession() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_db] = override_get_db
    app.state.test_session_factory = TestSession

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()

    async def _dispose():
        async with engine.begin() as conn:
            await _drop_tables(conn)
        await engine.dispose()

    _run(_dispose())


def register(client: TestClient, email: str, password: str = "s3cret-pw!"):
    """Register a user; the auth cookie is stored on the client."""
    response = client.post(
        "/api/auth/register", json={"email": email, "password": password}
    )
    assert response.status_code == 201, response.text
    return response.json()
