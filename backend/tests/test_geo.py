import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import geo
from database import get_db
from main import create_app
from models import Base, User
from tests.conftest import _run

TEST_PG_URL = os.getenv(
    "TEST_DATABASE_URL",
    "postgresql+asyncpg://darukaa:darukaa@localhost:5432/darukaa",
)
RUN_ID = uuid.uuid4().hex[:8]

TRIANGLE = {
    "type": "Polygon",
    "coordinates": [[[77.0, 28.0], [78.0, 28.0], [77.5, 29.0], [77.0, 28.0]]],
}
BOWTIE = {
    "type": "Polygon",
    "coordinates": [[[0.0, 0.0], [2.0, 2.0], [2.0, 0.0], [0.0, 2.0], [0.0, 0.0]]],
}


def _postgres_available() -> bool:
    async def _ping():
        engine = create_async_engine(TEST_PG_URL, poolclass=NullPool)
        try:
            async with engine.connect():
                return True
        except Exception:
            return False
        finally:
            await engine.dispose()

    return _run(_ping())


needs_postgres = pytest.mark.skipif(
    not _postgres_available(),
    reason="Postgres not reachable (set TEST_DATABASE_URL)",
)


@pytest.fixture()
def pg_client():
    # NullPool: every checkout opens a fresh connection in the *current*
    # event loop, so setup (loop A), TestClient requests (loop B) and
    # teardown (loop C) never share loop-bound asyncpg connections.
    engine = create_async_engine(TEST_PG_URL, poolclass=NullPool)
    TestSession = async_sessionmaker(engine, expire_on_commit=False)

    async def _init():
        async with engine.begin() as conn:
            # checkfirst: adds missing tables (e.g. sites) to shared DBs
            await conn.run_sync(Base.metadata.create_all)

    _run(_init())

    async def override_get_db():
        async with TestSession() as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()

    async def _cleanup():
        async with TestSession() as session:
            await session.execute(
                delete(User).where(User.email.like(f"geo-{RUN_ID}-%"))
            )
            await session.commit()

    _run(_cleanup())
    _run(engine.dispose())


def _register(client: TestClient, tag: str) -> dict:
    email = f"geo-{RUN_ID}-{tag}-{uuid.uuid4().hex[:6]}@example.com"
    response = client.post(
        "/api/auth/register", json={"email": email, "password": "s3cret-pw!"}
    )
    assert response.status_code == 201, response.text
    return response.json()


def _project(client: TestClient, name: str) -> dict:
    response = client.post("/api/projects", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()


def _site(client: TestClient, project_id: str, name: str, boundary=None) -> dict:
    response = client.post(
        "/api/sites",
        json={
            "name": name,
            "project_id": project_id,
            "boundary": boundary or TRIANGLE,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


@needs_postgres
def test_create_site_round_trips_geojson(pg_client):
    _register(pg_client, "roundtrip")
    project = _project(pg_client, "Fields")

    body = _site(pg_client, project["id"], "North field")
    assert body["boundary"] == TRIANGLE
    assert body["area_m2"] > 0
    assert "id" in body

    fetched = pg_client.get(f"/api/sites/{body['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["boundary"] == TRIANGLE


@needs_postgres
def test_geojson_endpoint_shape_and_filter(pg_client):
    _register(pg_client, "geojson")
    pa = _project(pg_client, "A")
    pb = _project(pg_client, "B")
    _site(pg_client, pa["id"], "a1")
    _site(pg_client, pa["id"], "a2")
    _site(pg_client, pb["id"], "b1")

    collection = pg_client.get("/api/sites/geojson").json()
    assert collection["type"] == "FeatureCollection"
    assert len(collection["features"]) == 3
    feature = collection["features"][0]
    assert feature["geometry"]["type"] == "Polygon"
    assert set(feature["properties"]) == {"id", "name", "project_id", "color"}

    filtered = pg_client.get(f"/api/sites/geojson?project_id={pa['id']}").json()
    assert len(filtered["features"]) == 2

    listed = pg_client.get(f"/api/sites?project_id={pb['id']}").json()
    assert [s["name"] for s in listed] == ["b1"]


@needs_postgres
def test_invalid_polygons_rejected(pg_client):
    _register(pg_client, "invalid")
    project = _project(pg_client, "Fields")

    point = {"type": "Point", "coordinates": [77.0, 28.0]}
    response = pg_client.post(
        "/api/sites",
        json={"name": "x", "project_id": project["id"], "boundary": point},
    )
    assert response.status_code == 422

    response = pg_client.post(
        "/api/sites",
        json={"name": "x", "project_id": project["id"], "boundary": BOWTIE},
    )
    assert response.status_code == 422

    degenerate = {"type": "Polygon", "coordinates": [[[0.0, 0.0], [0.0, 0.0]]]}
    response = pg_client.post(
        "/api/sites",
        json={"name": "x", "project_id": project["id"], "boundary": degenerate},
    )
    assert response.status_code == 422


@needs_postgres
def test_site_name_unique_per_project(pg_client):
    _register(pg_client, "uniquesite")
    pa = _project(pg_client, "A")
    pb = _project(pg_client, "B")
    _site(pg_client, pa["id"], "Field")

    dup = pg_client.post(
        "/api/sites",
        json={"name": "Field", "project_id": pa["id"], "boundary": TRIANGLE},
    )
    assert dup.status_code == 409

    ok = pg_client.post(
        "/api/sites",
        json={"name": "Field", "project_id": pb["id"], "boundary": TRIANGLE},
    )
    assert ok.status_code == 201


@needs_postgres
def test_update_and_delete_site(pg_client):
    _register(pg_client, "updatedelete")
    pa = _project(pg_client, "A")
    pb = _project(pg_client, "B")
    site = _site(pg_client, pa["id"], "Old name")
    _site(pg_client, pa["id"], "Sibling")

    renamed = pg_client.patch(f"/api/sites/{site['id']}", json={"name": "New"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "New"

    clash = pg_client.patch(f"/api/sites/{site['id']}", json={"name": "Sibling"})
    assert clash.status_code == 409

    moved = pg_client.patch(f"/api/sites/{site['id']}", json={"project_id": pb["id"]})
    assert moved.status_code == 200
    assert moved.json()["project_id"] == pb["id"]

    bad = pg_client.patch(f"/api/sites/{site['id']}", json={"boundary": BOWTIE})
    assert bad.status_code == 422

    assert pg_client.delete(f"/api/sites/{site['id']}").status_code == 204
    assert pg_client.get(f"/api/sites/{site['id']}").status_code == 404


@needs_postgres
def test_sites_isolated_between_users(pg_client):
    _register(pg_client, "owner")
    project = _project(pg_client, "Mine")
    site = _site(pg_client, project["id"], "Secret field")

    pg_client.post("/api/auth/logout")
    _register(pg_client, "stranger")

    assert pg_client.get("/api/sites").json() == []
    assert pg_client.get("/api/sites/geojson").json()["features"] == []
    assert pg_client.get(f"/api/sites/{site['id']}").status_code == 404
    assert pg_client.delete(f"/api/sites/{site['id']}").status_code == 404
    forbidden = pg_client.post(
        "/api/sites",
        json={
            "name": "Hijack",
            "project_id": project["id"],
            "boundary": TRIANGLE,
        },
    )
    assert forbidden.status_code == 404


@needs_postgres
def test_project_delete_cascades_sites_and_counts(pg_client):
    _register(pg_client, "cascade")
    project = _project(pg_client, "Doomed")
    _site(pg_client, project["id"], "s1")
    _site(pg_client, project["id"], "s2")

    listed = pg_client.get("/api/projects").json()
    assert listed[0]["site_count"] == 2

    assert pg_client.delete(f"/api/projects/{project['id']}").status_code == 204
    assert pg_client.get("/api/sites/geojson").json()["features"] == []


def test_parse_boundary_valid_triangle():
    wkt = geo.parse_boundary(TRIANGLE)
    assert wkt.startswith("POLYGON")


def test_parse_boundary_rejects_non_polygon():
    try:
        geo.parse_boundary({"type": "Point", "coordinates": [1.0, 2.0]})
    except ValueError as exc:
        assert "Polygon" in str(exc)
    else:
        raise AssertionError("expected ValueError")


def test_parse_boundary_rejects_bowtie():
    try:
        geo.parse_boundary(BOWTIE)
    except ValueError as exc:
        assert "valid" in str(exc) or "area" in str(exc)
    else:
        raise AssertionError("expected ValueError")
