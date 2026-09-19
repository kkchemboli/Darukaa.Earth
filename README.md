# Darukaa-Earth

Darukaa-Earth is a full-stack geospatial application for managing land projects with spatial analytics, built with a React + Vite frontend and a FastAPI + PostgreSQL/PostGIS backend.

---

## 1. High-Level Architecture

**System Overview**: Darukaa-Earth combines a React + Vite frontend with a FastAPI + PostgreSQL/PostGIS backend, designed for land project management with spatial analytics.

![img1](assets/architecture.png)

**Scalability & Optimization**:
- **Streaming over persistent storage**: Backend processes geospatial data via async streaming (FastAPI `async def` + `asyncpg`) directly through the request/response cycle—no writing to persistent disk storage for each operation.
- **Impact on scalability**: Eliminates disk I/O bottleneck per request; database holds only boundary geometries (small WKT records), not computed analytics payloads, which are cached transiently.
- **Unlimited database scale**: Since only spatial indexes and minimal boundary data are persisted, the PostgreSQL/PostGIS backend supports arbitrarily large numbers of sites/projects without storage bloat—analytics cache auto-invalidation via boundary hash ensures only changed records are recomputed.
- **No per-request download-to-db**: Data streams through the pipeline (frontend → API → PostGIS spatial query → GeoJSON response) without requiring bulk import into tables, keeping the active dataset tiny relative to possible scale.

**Automated Tests**:
- CI pipeline runs pytest (backend) and vitest (frontend) on every push/PR to main.
- Only runs job suites for affected areas via `dorny/paths-filter`.
- Impact: Catches regressions early, maintains code confidence, serves as living documentation of expected behavior.

---

## 2. Database Schema

**Core Tables & Relationships**:
- `users` (id, email, password, active status, timestamps)
- `projects` (id, owner_id→users, name, description, color, timestamps) with unique constraint per owner
- `sites` (id, project_id→projects, name, boundary Geometry SRID 4326, timestamps) with unique constraint per project
- `site_analytics_cache` (site_id→sites PK, boundary_hash SHA256, payload JSON, computed_at)

**Impact**:
- Ensures data integrity through unique constraints and proper foreign key relationships with CASCADE delete.
- Spatial indexing via PostGIS enables efficient bounding-box filtered queries.
- Cache keyed by boundary hash eliminates redundant zonal statistic recomputation when boundaries unchanged.

---

## 3. Local Development Setup

**Impact**:
- Docker Compose provides instant PostgreSQL/PostGIS environment (`docker compose up -d`).
- `.env.example` files guide configuration of DATABASE_URL, JWT_SECRET, CORS, and Mapbox token.
- Reduces time-to-first-run and eliminates environment mismatch between developer machines.

**Setup Steps**:
1. Clone repo + `cp .env.example .env` for both backend and frontend.
2. Start database via `docker compose up -d` or manual POSTGRES setup.
3. Install deps: `pip install -r backend/requirements.txt` and `npm install` in frontend.
4. Initialize DB (`init_db()` runs on first backend start).
5. Start servers: `fastapi run` (backend) + `npm run dev` (frontend).

---

## 4. CI/CD Pipeline - Behavior

**GitHub Actions Workflow** (`.github/workflows/ci.yml`):
- Triggers on `push` to `main` and `pull_request` to `main`.
- `changes` job uses `dorny/paths-filter` to detect if frontend, backend, or docker-compose files changed.
- **Only runs affected job suites**: `if: needs.changes.outputs.frontend == 'true'` for frontend job; `if: needs.changes.outputs.backend == 'true'` for backend job.
- **Deployment condition**: Production-like deploy only proceeds when BOTH frontend AND backend checks pass AND both areas were touched (changed files include both `frontend/**` and `backend/**`).
- **Frontend job**: `npm ci` → `npm run format:check` → `npm run lint` → `npm run test` → `npm run build`.
- **Backend job**: Spins up PostgreSQL service via GitHub Actions, `pip install -r requirements-dev.txt` → `ruff format --check` → `ruff check` → `pytest`.
- **Concurrency**: Groups runs by workflow+branch, cancels in-progress runs for same branch.
- **Quality tools**: Enforces `husky` git hooks (local), `ruff` (linting + formatting), and `prettier` (code formatting) across the team.

**Impact**:
- Automated quality gates on every contribution catch linting, formatting, and test failures before merge.
- Path-filtering optimizes CI time by running only relevant job suites for changed files.
- Consistent test execution environment (Python 3.11, Node 20) across all contributors.
- Early detection of integration issues via PR testing against real PostgreSQL service.
- Deployment blocking: No release occurs unless both frontend and backend suites pass when their respective areas are modified—prevents partial or broken deployments.

---

## 5. Tradeoffs with Reasoning

| Tradeoff | Reasoning |
|---|---|
| **Async I/O vs. Simplicity** | Using `async def` + `asyncpg` enables concurrent request handling and non-blocking DB queries, but introduces complexity in error handling and requires all dependencies (including `esa.zonal()`) to be async-compatible. |
| **PostGIS Dependency** | Spatial queries via `ST_Intersects`/`ST_MakeEnvelope` provide powerful filtering but require PostGIS extension, limiting deployment options to PostgreSQL-compatible environments. |
| **Boundary Hash Caching** | Caching analytics by SHA256 boundary hash eliminates redundant computation but adds storage overhead and requires invalidation on boundary edits (handled via delete-before-insert in update endpoint). |
| **Feature Limits on GeoJSON** | Enforcing `DEFAULT_GEOJSON_LIMIT=500`/`MAX=2000` prevents oversized responses and client degradation, but may require pagination for projects with many sites. |
| **Streaming vs. Bulk Import** | Streaming data through API endpoints (no persistent disk storage per request) enables horizontal scalability and supports virtually unlimited database size, but requires careful client handling for large GeoJSON payloads and may need chunked loading for truly massive datasets. |

---