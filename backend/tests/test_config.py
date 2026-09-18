from config import normalize_database_url


def test_normalize_render_postgres_url():
    assert (
        normalize_database_url("postgres://user:pass@host:5432/db")
        == "postgresql+asyncpg://user:pass@host:5432/db"
    )


def test_normalize_plain_postgresql_url():
    assert (
        normalize_database_url("postgresql://user:pass@host:5432/db")
        == "postgresql+asyncpg://user:pass@host:5432/db"
    )


def test_normalize_leaves_asyncpg_url_alone():
    url = "postgresql+asyncpg://user:pass@host:5432/db"
    assert normalize_database_url(url) == url


def test_normalize_preserves_query_params():
    assert (
        normalize_database_url("postgres://user:pass@host:5432/db?sslmode=require")
        == "postgresql+asyncpg://user:pass@host:5432/db?sslmode=require"
    )
