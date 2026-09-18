"""Backward-compat pagination/bbox contract (Option A).

No params -> historical behavior, capped at server defaults.
Invalid params -> 422 before touching PostGIS (works on SQLite CI).
"""

from tests.conftest import register


def _create_project(client, name):
    response = client.post("/api/projects", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()


def test_projects_list_defaults_are_capped_with_total_count(client):
    register(client, "ada@example.com")
    _create_project(client, "Alpha")
    _create_project(client, "Beta")

    response = client.get("/api/projects")
    assert response.status_code == 200
    assert len(response.json()) == 2
    assert response.headers["X-Total-Count"] == "2"


def test_projects_pagination_limit_offset(client):
    register(client, "ada@example.com")
    _create_project(client, "Alpha")
    _create_project(client, "Beta")
    _create_project(client, "Gamma")

    first_page = client.get("/api/projects?limit=2")
    assert first_page.status_code == 200
    assert [p["name"] for p in first_page.json()] == ["Alpha", "Beta"]
    assert first_page.headers["X-Total-Count"] == "3"

    second_page = client.get("/api/projects?limit=2&offset=2")
    assert second_page.status_code == 200
    assert [p["name"] for p in second_page.json()] == ["Gamma"]


def test_projects_pagination_rejects_invalid_params(client):
    register(client, "ada@example.com")
    assert client.get("/api/projects?limit=0").status_code == 422
    assert client.get("/api/projects?limit=9999").status_code == 422
    assert client.get("/api/projects?offset=-1").status_code == 422


def test_sites_endpoints_validate_pagination_before_db(client):
    register(client, "ada@example.com")
    assert client.get("/api/sites?limit=0").status_code == 422
    assert client.get("/api/sites?limit=99999").status_code == 422
    assert client.get("/api/sites/geojson?limit=0").status_code == 422
    assert client.get("/api/sites/geojson?limit=99999").status_code == 422
    assert client.get("/api/sites/geojson?offset=-1").status_code == 422


def test_sites_endpoints_reject_bad_bbox_before_db(client):
    register(client, "ada@example.com")
    assert client.get("/api/sites?bbox=not-a-bbox").status_code == 422
    assert client.get("/api/sites?bbox=1,2,3").status_code == 422
    assert client.get("/api/sites/geojson?bbox=10,10,5,5").status_code == 422
    assert client.get("/api/sites/geojson?bbox=-200,0,10,10").status_code == 422


def test_parse_bbox_helper():
    from routers.sites import _parse_bbox_or_422

    assert _parse_bbox_or_422(None) is None
    assert _parse_bbox_or_422("10,20,30,40") == (10.0, 20.0, 30.0, 40.0)
