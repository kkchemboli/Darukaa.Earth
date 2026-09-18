from tests.conftest import register


def _create(client, name="Green Valley", **kwargs):
    payload = {"name": name, **kwargs}
    response = client.post("/api/projects", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def test_unauthenticated_requests_return_401(client):
    client.post("/api/auth/logout")
    assert client.get("/api/projects").status_code == 401
    assert client.post("/api/projects", json={"name": "X"}).status_code == 401


def test_create_project_returns_defaults(client):
    register(client, "ada@example.com")
    body = _create(client)
    assert body["name"] == "Green Valley"
    assert body["description"] == ""
    assert body["color"] == "#3b82f6"
    assert body["site_count"] == 0
    assert "id" in body and "owner_id" in body


def test_create_project_with_all_fields(client):
    register(client, "ada@example.com")
    body = _create(
        client,
        name="Coastal",
        description="Mangrove restoration",
        color="#16a34a",
    )
    assert body["description"] == "Mangrove restoration"
    assert body["color"] == "#16a34a"


def test_create_project_rejects_bad_input(client):
    register(client, "ada@example.com")
    assert client.post("/api/projects", json={"name": ""}).status_code == 422
    assert (
        client.post("/api/projects", json={"name": "X", "color": "red"}).status_code
        == 422
    )


def test_list_returns_only_own_projects_in_order(client):
    register(client, "ada@example.com")
    first = _create(client, name="Alpha")
    second = _create(client, name="Beta")
    body = client.get("/api/projects").json()
    assert [p["id"] for p in body] == [first["id"], second["id"]]


def test_get_update_delete_project(client):
    register(client, "ada@example.com")
    created = _create(client)

    fetched = client.get(f"/api/projects/{created['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["name"] == "Green Valley"

    updated = client.patch(
        f"/api/projects/{created['id']}",
        json={"name": "Green Valley 2", "color": "#dc2626"},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Green Valley 2"
    assert updated.json()["color"] == "#dc2626"

    assert (
        client.patch(
            f"/api/projects/{created['id']}", json={"color": "nope"}
        ).status_code
        == 422
    )

    assert client.delete(f"/api/projects/{created['id']}").status_code == 204
    assert client.get(f"/api/projects/{created['id']}").status_code == 404
    assert client.get("/api/projects").json() == []


def test_duplicate_name_returns_409(client):
    register(client, "ada@example.com")
    _create(client, name="Green Valley")
    response = client.post("/api/projects", json={"name": "Green Valley"})
    assert response.status_code == 409
    assert response.json()["detail"] == "Project name already exists"


def test_rename_onto_existing_name_returns_409(client):
    register(client, "ada@example.com")
    _create(client, name="Alpha")
    beta = _create(client, name="Beta")
    response = client.patch(f"/api/projects/{beta['id']}", json={"name": "Alpha"})
    assert response.status_code == 409


def test_same_name_allowed_for_different_users(client):
    register(client, "ada@example.com")
    _create(client, name="Green Valley")

    client.post("/api/auth/logout")
    register(client, "bob@example.com")
    body = _create(client, name="Green Valley")
    assert body["name"] == "Green Valley"


def test_projects_are_isolated_between_users(client):
    register(client, "ada@example.com")
    project = _create(client, name="Ada's project")

    client.post("/api/auth/logout")
    register(client, "bob@example.com")

    # Bob sees none of Ada's projects and cannot touch them
    assert client.get("/api/projects").json() == []
    assert client.get(f"/api/projects/{project['id']}").status_code == 404
    assert (
        client.patch(
            f"/api/projects/{project['id']}", json={"name": "Hijacked"}
        ).status_code
        == 404
    )
    assert client.delete(f"/api/projects/{project['id']}").status_code == 404

    # Bob's own project works fine
    own = _create(client, name="Bob's project")
    assert [p["id"] for p in client.get("/api/projects").json()] == [own["id"]]

    # Ada's project is untouched
    client.post("/api/auth/logout")
    login = client.post(
        "/api/auth/login",
        json={"email": "ada@example.com", "password": "s3cret-pw!"},
    )
    assert login.status_code == 200
    assert client.get(f"/api/projects/{project['id']}").status_code == 200
