import asyncio
import os

os.environ["SKIP_DB_INIT"] = "1"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

import security
from database import get_db
from main import create_app
from models import Base, User

TEST_DB_URL = "sqlite+aiosqlite:///:memory:"


def _run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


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
            await conn.run_sync(Base.metadata.create_all)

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
            await conn.run_sync(Base.metadata.drop_all)
        await engine.dispose()

    _run(_dispose())


def _get_user(client: TestClient, email: str) -> User | None:
    async def _fetch():
        factory = client.app.state.test_session_factory
        async with factory() as session:
            user = (
                await session.execute(select(User).where(User.email == email))
            ).scalar_one_or_none()
            if user is not None:
                # Detach so attribute access works outside the session
                session.expunge(user)
            return user

    return _run(_fetch())


def test_register_creates_user_and_sets_httponly_cookie(client):
    response = client.post(
        "/api/auth/register",
        json={"email": "Ada@example.com", "password": "s3cret-pw!"},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["email"] == "ada@example.com"
    assert "id" in body
    assert "hashed_password" not in body

    set_cookie = response.headers.get("set-cookie", "")
    assert "access_token=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "SameSite=lax" in set_cookie

    # users table was created and row persisted
    assert _get_user(client, "ada@example.com") is not None

    # Cookie is sent automatically on subsequent requests
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "ada@example.com"


def test_register_duplicate_email_returns_409(client):
    payload = {"email": "dup@example.com", "password": "s3cret-pw!"}
    assert client.post("/api/auth/register", json=payload).status_code == 201
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code == 409
    # Case-insensitive duplicate must also conflict
    response = client.post(
        "/api/auth/register",
        json={"email": "DUP@example.com", "password": "s3cret-pw!"},
    )
    assert response.status_code == 409


def test_register_rejects_short_password(client):
    response = client.post(
        "/api/auth/register",
        json={"email": "short@example.com", "password": "short"},
    )
    assert response.status_code == 422


def test_register_rejects_invalid_email(client):
    response = client.post(
        "/api/auth/register",
        json={"email": "not-an-email", "password": "s3cret-pw!"},
    )
    assert response.status_code == 422


def test_login_success_sets_cookie(client):
    client.post(
        "/api/auth/register",
        json={"email": "login@example.com", "password": "s3cret-pw!"},
    )
    client.post("/api/auth/logout")

    response = client.post(
        "/api/auth/login",
        json={"email": "login@example.com", "password": "s3cret-pw!"},
    )
    assert response.status_code == 200, response.text
    assert "access_token=" in response.headers.get("set-cookie", "")
    assert client.get("/api/auth/me").status_code == 200


def test_login_wrong_password_returns_401(client):
    client.post(
        "/api/auth/register",
        json={"email": "wrongpw@example.com", "password": "s3cret-pw!"},
    )
    client.post("/api/auth/logout")
    response = client.post(
        "/api/auth/login",
        json={"email": "wrongpw@example.com", "password": "nope-nope-nope"},
    )
    assert response.status_code == 401


def test_login_unknown_email_returns_401(client):
    response = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "s3cret-pw!"},
    )
    assert response.status_code == 401


def test_me_without_auth_returns_401(client):
    client.post("/api/auth/logout")
    response = client.get("/api/auth/me")
    assert response.status_code == 401


def test_me_with_invalid_token_returns_401(client):
    client.cookies.set("access_token", "bogus-token")
    response = client.get("/api/auth/me")
    assert response.status_code == 401


def test_me_with_bearer_header_works(client):
    register = client.post(
        "/api/auth/register",
        json={"email": "bearer@example.com", "password": "s3cret-pw!"},
    )
    token = register.cookies.get("access_token")
    assert token
    client.post("/api/auth/logout")
    response = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    assert response.json()["email"] == "bearer@example.com"


def test_logout_clears_cookie(client):
    client.post(
        "/api/auth/register",
        json={"email": "logout@example.com", "password": "s3cret-pw!"},
    )
    assert client.get("/api/auth/me").status_code == 200
    logout = client.post("/api/auth/logout")
    assert logout.status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_password_is_hashed_not_stored_plain(client):
    client.post(
        "/api/auth/register",
        json={"email": "hash@example.com", "password": "s3cret-pw!"},
    )
    user = _get_user(client, "hash@example.com")
    assert user is not None
    assert user.hashed_password != "s3cret-pw!"
    assert security.verify_password("s3cret-pw!", user.hashed_password) is True


def test_hash_password_roundtrip():
    hashed = security.hash_password("s3cret-pw!")
    assert hashed != "s3cret-pw!"
    assert security.verify_password("s3cret-pw!", hashed) is True
    assert security.verify_password("wrong", hashed) is False


def test_decode_access_token_roundtrip():
    token = security.create_access_token("some-user-id")
    assert security.decode_access_token(token) == "some-user-id"
    assert security.decode_access_token("garbage") is None
