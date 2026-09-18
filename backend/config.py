import os

JWT_SECRET = os.getenv("JWT_SECRET", "change-me-in-prod-min-32-chars")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "60"))

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+asyncpg://darukaa:darukaa@localhost:5432/darukaa",
)


def normalize_database_url(url: str) -> str:
    """Route Render-style URLs through the asyncpg driver.

    Render issues ``postgres://...`` URLs; this app runs async SQLAlchemy,
    which needs ``postgresql+asyncpg://...``.
    """
    if url.startswith("postgres://"):
        return "postgresql+asyncpg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + url[len("postgresql://") :]
    return url


DATABASE_URL = normalize_database_url(DATABASE_URL)

COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() in {"1", "true", "yes"}
# "lax" for same-site dev (localhost); use "none" with COOKIE_SECURE=true
# in production when the frontend is on a different domain.
COOKIE_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax")
AUTH_COOKIE_NAME = "access_token"

# Comma-separated list of allowed CORS origins
CORS_ALLOW_ORIGINS = os.getenv("CORS_ALLOW_ORIGINS", "http://localhost:5173")
