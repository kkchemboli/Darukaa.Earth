import os
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import geo
from database import get_db
from main import create_app
from models import Base, SiteAnalyticsCache, User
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
def pg_client(monkeypatch):
    # NullPool: every checkout opens a fresh connection in the *current*
    # event loop, so setup (loop A), TestClient requests (loop B) and
    # teardown (loop C) never share loop-bound asyncpg connections.
    engine = create_async_engine(TEST_PG_URL, poolclass=NullPool)
    TestSession = async_sessionmaker(engine, expire_on_commit=False)

    # Site creation warms the analytics cache in the background: keep all
    # zonal compute stubbed (no CEDA in tests) and point the warmer at the
    # test database. Per-test monkeypatching still overrides the stub.
    monkeypatch.setattr("routers.sites.SessionLocal", TestSession)
    monkeypatch.setattr("esa.zonal", _stub_zonal())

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
    app.state.test_session_factory = TestSession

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


FAKE_ZONAL = {
    "years": [2020, 2021],
    "means": [10.0, 12.0],
    "counts": [4, 4],
    "hist_year": 2021,
    "hist_edges": [0.0, 6.0, 12.0],
    "hist_counts": [1, 3],
}

EMPTY_ZONAL = {
    "years": [],
    "means": [],
    "counts": [],
    "hist_year": None,
    "hist_edges": [],
    "hist_counts": [],
}


def _stub_zonal(calls=None, payload=None):
    async def fake(boundary, years=None, open_fn=None):
        if calls is not None:
            calls.append(boundary)
        return dict(payload if payload is not None else FAKE_ZONAL)

    return fake


@needs_postgres
def test_site_analytics_shape_and_math(pg_client, monkeypatch):
    _register(pg_client, "analytics")
    project = _project(pg_client, "Monitored")
    site = _site(pg_client, project["id"], "Plot A")
    monkeypatch.setattr("esa.zonal", _stub_zonal())

    response = pg_client.get(f"/api/sites/{site['id']}/analytics")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["site_id"] == site["id"]
    assert body["years"] == [2020, 2021]
    assert body["agb_mean"] == [10.0, 12.0]
    area_ha = body["site_area_m2"] / 10000
    assert body["agb_total"] == pytest.approx(
        [10.0 * area_ha, 12.0 * area_ha], rel=1e-3
    )
    assert body["change"][0] is None
    assert body["change"][1] == pytest.approx(2.0 * area_ha, rel=1e-3)
    assert body["hist_year"] == 2021
    assert body["summary"]["total_latest"] == pytest.approx(12.0 * area_ha, rel=1e-3)
    assert body["area_share_pct"] == 100.0
    assert body["carbon_share_pct"] == 100.0


@needs_postgres
def test_site_analytics_caches_per_boundary(pg_client, monkeypatch):
    _register(pg_client, "cache")
    project = _project(pg_client, "Cached")
    site = _site(pg_client, project["id"], "Plot A")
    _clear_cache(pg_client, site["id"])
    calls: list = []
    monkeypatch.setattr("esa.zonal", _stub_zonal(calls))

    first = pg_client.get(f"/api/sites/{site['id']}/analytics").json()
    second = pg_client.get(f"/api/sites/{site['id']}/analytics").json()
    assert first == second
    assert len(calls) == 1

    # Boundary edit invalidates the cache.
    moved = {
        "type": "Polygon",
        "coordinates": [[[77.0, 28.0], [79.0, 28.0], [78.0, 29.0], [77.0, 28.0]]],
    }
    assert (
        pg_client.patch(
            f"/api/sites/{site['id']}", json={"boundary": moved}
        ).status_code
        == 200
    )
    pg_client.get(f"/api/sites/{site['id']}/analytics")
    assert len(calls) == 2


@needs_postgres
def test_site_analytics_empty_clip(pg_client, monkeypatch):
    _register(pg_client, "emptyclip")
    project = _project(pg_client, "Ocean")
    site = _site(pg_client, project["id"], "Nowhere")
    _clear_cache(pg_client, site["id"])
    monkeypatch.setattr("esa.zonal", _stub_zonal(payload=EMPTY_ZONAL))

    body = pg_client.get(f"/api/sites/{site['id']}/analytics").json()
    assert body["years"] == []
    assert body["agb_mean"] == []
    assert body["hist_year"] is None
    assert body["summary"]["total_latest"] == 0.0
    assert body["carbon_share_pct"] == 0.0


@needs_postgres
def test_site_analytics_shares(pg_client, monkeypatch):
    _register(pg_client, "shares")
    project = _project(pg_client, "Shared")
    first = _site(pg_client, project["id"], "One")
    second = _site(pg_client, project["id"], "Two")
    monkeypatch.setattr("esa.zonal", _stub_zonal())

    a = pg_client.get(f"/api/sites/{first['id']}/analytics").json()
    b = pg_client.get(f"/api/sites/{second['id']}/analytics").json()
    assert a["area_share_pct"] + b["area_share_pct"] == pytest.approx(100, abs=0.2)
    assert a["carbon_share_pct"] + b["carbon_share_pct"] == pytest.approx(100, abs=0.2)
    assert a["project_carbon_total"] == pytest.approx(b["project_carbon_total"])


@needs_postgres
def test_site_analytics_rejects_foreign_site(pg_client):
    _register(pg_client, "analytics-owner")
    project = _project(pg_client, "Mine")
    site = _site(pg_client, project["id"], "Mine")

    pg_client.post("/api/auth/logout")
    _register(pg_client, "analytics-stranger")
    response = pg_client.get(f"/api/sites/{site['id']}/analytics")
    assert response.status_code == 404


def _read_cache(client: TestClient, site_id: str):

    async def _fetch():
        factory = client.app.state.test_session_factory
        async with factory() as session:
            row = (
                await session.execute(
                    select(SiteAnalyticsCache).where(
                        SiteAnalyticsCache.site_id == uuid.UUID(site_id)
                    )
                )
            ).scalar_one_or_none()
            if row is not None:
                session.expunge(row)
            return row

    return _run(_fetch())


def _clear_cache(client: TestClient, site_id: str) -> None:
    """Remove warmer-written rows so a per-test stub takes effect."""

    async def _delete():
        factory = client.app.state.test_session_factory
        async with factory() as session:
            await session.execute(
                delete(SiteAnalyticsCache).where(
                    SiteAnalyticsCache.site_id == uuid.UUID(site_id)
                )
            )
            await session.commit()

    _run(_delete())


@needs_postgres
def test_create_warms_analytics_cache(pg_client):
    _register(pg_client, "warm")
    project = _project(pg_client, "Warm")
    site = _site(pg_client, project["id"], "Warm site")
    row = _read_cache(pg_client, site["id"])
    assert row is not None
    assert row.payload["years"] == [2020, 2021]
    assert row.payload["means"] == [10.0, 12.0]


@needs_postgres
def test_warmer_failure_still_returns_201(pg_client, monkeypatch):
    async def boom(boundary, years=None, open_fn=None, fetch=None):
        raise RuntimeError("CEDA is down")

    monkeypatch.setattr("esa.zonal", boom)
    _register(pg_client, "warmfail")
    project = _project(pg_client, "WarmFail")
    site = _site(pg_client, project["id"], "Warm site")
    assert site["id"]
    assert _read_cache(pg_client, site["id"]) is None
