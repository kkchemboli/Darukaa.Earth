import asyncio
import hashlib
import json
import uuid

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Response,
    status,
)
from geoalchemy2 import Geography, WKTElement
from geoalchemy2 import functions as geo_func
from shapely import wkt as shapely_wkt
from sqlalchemy import cast, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

import esa
import geo
from database import SessionLocal, get_db
from models import Project, Site, SiteAnalyticsCache, User
from routers.auth import get_current_user
from schemas import SiteAnalyticsOut, SiteCreate, SiteOut, SiteUpdate

router = APIRouter(prefix="/api/sites", tags=["sites"])


async def _require_project(
    project_id: uuid.UUID, user: User, db: AsyncSession
) -> Project:
    project = await db.get(Project, project_id)
    if project is None or project.owner_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    return project


async def _get_owned_site(site_id: uuid.UUID, user: User, db: AsyncSession) -> Site:
    site = (
        await db.execute(
            select(Site)
            .join(Project, Site.project_id == Project.id)
            .where(Site.id == site_id, Project.owner_id == user.id)
        )
    ).scalar_one_or_none()
    if site is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site not found"
        )
    return site


async def _ensure_site_name_available(
    name: str,
    project_id: uuid.UUID,
    db: AsyncSession,
    exclude_id: uuid.UUID | None = None,
) -> None:
    query = select(Site).where(Site.project_id == project_id, Site.name == name)
    if exclude_id is not None:
        query = query.where(Site.id != exclude_id)
    existing = (await db.execute(query)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Site name already exists in this project",
        )


def _parse_boundary_or_422(boundary: dict) -> WKTElement:
    try:
        wkt = geo.parse_boundary(boundary)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    return WKTElement(wkt, srid=4326)


DEFAULT_SITES_LIMIT = 100
MAX_SITES_LIMIT = 1000
DEFAULT_GEOJSON_LIMIT = 500
MAX_GEOJSON_LIMIT = 2000


def _parse_bbox_or_422(value: str | None) -> tuple[float, float, float, float] | None:
    """Parse `?bbox=minx,miny,maxx,maxy` (WGS84) or raise 422.

    Returns None when no bbox was supplied (backward-compat: no filtering).
    """
    if value is None:
        return None
    try:
        parts = [float(p.strip()) for p in value.split(",")]
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="bbox must be 'minx,miny,maxx,maxy' with numeric values",
        ) from None
    if len(parts) != 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="bbox must be 'minx,miny,maxx,maxy'",
        )
    minx, miny, maxx, maxy = parts
    if not (minx < maxx and miny < maxy):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="bbox requires minx < maxx and miny < maxy",
        )
    if not (
        -180 <= minx <= 180
        and -180 <= maxx <= 180
        and -90 <= miny <= 90
        and -90 <= maxy <= 90
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="bbox must be within WGS84 bounds",
        )
    return (minx, miny, maxx, maxy)


def _apply_bbox(query, bbox: tuple[float, float, float, float] | None):
    if bbox is None:
        return query
    minx, miny, maxx, maxy = bbox
    envelope = geo_func.ST_MakeEnvelope(minx, miny, maxx, maxy, 4326)
    return query.where(geo_func.ST_Intersects(Site.boundary, envelope))


async def _site_out(db: AsyncSession, site: Site) -> SiteOut:
    geojson_str, area_m2 = (
        await db.execute(
            select(
                geo_func.ST_AsGeoJSON(Site.boundary),
                geo_func.ST_Area(cast(Site.boundary, Geography)),
            ).where(Site.id == site.id)
        )
    ).one()
    return SiteOut(
        id=site.id,
        project_id=site.project_id,
        name=site.name,
        boundary=json.loads(str(geojson_str)),
        area_m2=float(area_m2 or 0),
        created_at=site.created_at,
        updated_at=site.updated_at,
    )


@router.get("/geojson")
async def sites_geojson(
    project_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=DEFAULT_GEOJSON_LIMIT, ge=1, le=MAX_GEOJSON_LIMIT),
    offset: int = Query(default=0, ge=0),
    bbox: str | None = Query(default=None, description="minx,miny,maxx,maxy in WGS84"),
) -> dict:
    bounds = _parse_bbox_or_422(bbox)
    query = (
        select(
            Site.id,
            Site.name,
            Site.project_id,
            Project.color,
            geo_func.ST_AsGeoJSON(Site.boundary),
        )
        .join(Project, Site.project_id == Project.id)
        .where(Project.owner_id == current_user.id)
        .order_by(Site.created_at)
        .limit(limit)
        .offset(offset)
    )
    if project_id is not None:
        query = query.where(Site.project_id == project_id)
    query = _apply_bbox(query, bounds)
    features = [
        {
            "type": "Feature",
            "id": str(site_id),
            "geometry": json.loads(str(geometry)),
            "properties": {
                "id": str(site_id),
                "name": name,
                "project_id": str(project_id_),
                "color": color,
            },
        }
        for site_id, name, project_id_, color, geometry in (
            await db.execute(query)
        ).all()
    ]
    return {"type": "FeatureCollection", "features": features}


@router.get("", response_model=list[SiteOut])
async def list_sites(
    project_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=DEFAULT_SITES_LIMIT, ge=1, le=MAX_SITES_LIMIT),
    offset: int = Query(default=0, ge=0),
    bbox: str | None = Query(default=None, description="minx,miny,maxx,maxy in WGS84"),
) -> list[SiteOut]:
    """List sites in one batched query (no per-site N+1).

    Backward compat: omitting limit/offset/bbox behaves as before,
    capped at DEFAULT_SITES_LIMIT instead of unbounded.
    """
    bounds = _parse_bbox_or_422(bbox)
    query = (
        select(
            Site.id,
            Site.project_id,
            Site.name,
            geo_func.ST_AsGeoJSON(Site.boundary),
            geo_func.ST_Area(cast(Site.boundary, Geography)),
            Site.created_at,
            Site.updated_at,
        )
        .join(Project, Site.project_id == Project.id)
        .where(Project.owner_id == current_user.id)
        .order_by(Site.created_at)
        .limit(limit)
        .offset(offset)
    )
    if project_id is not None:
        query = query.where(Site.project_id == project_id)
    query = _apply_bbox(query, bounds)
    rows = (await db.execute(query)).all()
    return [
        SiteOut(
            id=site_id,
            project_id=project_id_,
            name=name,
            boundary=json.loads(str(geojson_str)),
            area_m2=float(area_m2 or 0),
            created_at=created_at,
            updated_at=updated_at,
        )
        for site_id, project_id_, name, geojson_str, area_m2, created_at, updated_at in rows
    ]


@router.post("", response_model=SiteOut, status_code=status.HTTP_201_CREATED)
async def create_site(
    payload: SiteCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SiteOut:
    await _require_project(payload.project_id, current_user, db)
    await _ensure_site_name_available(payload.name, payload.project_id, db)
    site = Site(
        project_id=payload.project_id,
        name=payload.name,
        boundary=_parse_boundary_or_422(payload.boundary),
    )
    db.add(site)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Site name already exists in this project",
        ) from None
    await db.refresh(site)
    out = await _site_out(db, site)
    # Warm the analytics cache in the background so the panel is usually
    # instant by the time it is opened. Failures only log; the panel
    # falls back to computing on open.
    background_tasks.add_task(_warm_site_cache, str(site.id))
    return out


def _boundary_hash(wkt: str) -> str:
    return hashlib.sha256(wkt.encode()).hexdigest()


async def _warm_site_cache(site_id: str) -> None:
    """Compute and store one site's analytics outside any request."""
    import logging

    log = logging.getLogger(__name__)
    try:
        async with SessionLocal() as session:
            wkt = (
                await session.execute(
                    select(geo_func.ST_AsText(Site.boundary)).where(
                        Site.id == uuid.UUID(site_id)
                    )
                )
            ).scalar_one_or_none()
            if wkt is None:
                return
            bhash = _boundary_hash(str(wkt))
            existing = (
                await session.execute(
                    select(SiteAnalyticsCache).where(
                        SiteAnalyticsCache.site_id == uuid.UUID(site_id),
                        SiteAnalyticsCache.boundary_hash == bhash,
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                return
            boundary = shapely_wkt.loads(str(wkt)).__geo_interface__
            zonal = await esa.zonal(boundary)
            payload = {
                "years": zonal["years"],
                "means": zonal["means"],
                "counts": zonal["counts"],
                "hist_year": zonal["hist_year"],
                "hist_edges": zonal["hist_edges"],
                "hist_counts": zonal["hist_counts"],
            }
            await session.execute(
                delete(SiteAnalyticsCache).where(
                    SiteAnalyticsCache.site_id == uuid.UUID(site_id)
                )
            )
            session.add(
                SiteAnalyticsCache(
                    site_id=uuid.UUID(site_id),
                    boundary_hash=bhash,
                    payload=payload,
                )
            )
            await session.commit()
    except Exception as exc:  # warmer must never fail the request
        log.warning("Analytics warm-up failed for site %s: %r", site_id, exc)


@router.get("/{site_id}", response_model=SiteOut)
async def get_site(
    site_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SiteOut:
    return await _site_out(db, await _get_owned_site(site_id, current_user, db))


@router.get("/{site_id}/analytics", response_model=SiteAnalyticsOut)
async def site_analytics(
    site_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SiteAnalyticsOut:
    site = await _get_owned_site(site_id, current_user, db)
    siblings = (
        await db.execute(select(Site).where(Site.project_id == site.project_id))
    ).scalars()
    sibling_list = list(siblings)

    boundaries = (
        await db.execute(
            select(
                Site.id,
                geo_func.ST_AsText(Site.boundary),
                geo_func.ST_Area(cast(Site.boundary, Geography)),
            ).where(Site.project_id == site.project_id)
        )
    ).all()
    wkts = {sid: wkt for sid, wkt, _ in boundaries}
    areas = {sid: float(area or 0) for sid, _, area in boundaries}

    per_site: dict[uuid.UUID, dict] = {}
    misses: list[tuple[uuid.UUID, str, dict]] = []
    for sibling in sibling_list:
        wkt = wkts[sibling.id]
        bhash = _boundary_hash(str(wkt))
        cached = (
            await db.execute(
                select(SiteAnalyticsCache).where(
                    SiteAnalyticsCache.site_id == sibling.id,
                    SiteAnalyticsCache.boundary_hash == bhash,
                )
            )
        ).scalar_one_or_none()
        if cached is not None:
            per_site[sibling.id] = cached.payload
        else:
            geom = shapely_wkt.loads(wkt)
            misses.append((sibling.id, bhash, geom.__geo_interface__))

    if misses:
        computed = await asyncio.gather(
            *(esa.zonal(boundary) for _, _, boundary in misses)
        )
        for (sibling_id, bhash, _), zonal in zip(misses, computed):
            payload = {
                "years": zonal["years"],
                "means": zonal["means"],
                "counts": zonal["counts"],
                "hist_year": zonal["hist_year"],
                "hist_edges": zonal["hist_edges"],
                "hist_counts": zonal["hist_counts"],
            }
            await db.execute(
                delete(SiteAnalyticsCache).where(
                    SiteAnalyticsCache.site_id == sibling_id
                )
            )
            db.add(
                SiteAnalyticsCache(
                    site_id=sibling_id, boundary_hash=bhash, payload=payload
                )
            )
            per_site[sibling_id] = payload
        await db.commit()

    return _compose_analytics(site, per_site, areas)


def _compose_analytics(
    site: Site, per_site: dict[uuid.UUID, dict], areas: dict[uuid.UUID, float]
) -> SiteAnalyticsOut:
    zonal = per_site.get(site.id) or {
        "years": [],
        "means": [],
        "counts": [],
        "hist_year": None,
        "hist_edges": [],
        "hist_counts": [],
    }
    years = zonal["years"]
    site_area = areas.get(site.id, 0.0)
    area_ha = site_area / 10000
    totals = [round(mean * area_ha, 2) for mean in zonal["means"]]
    change: list[float | None] = [None]
    change.extend(round(b - a, 2) for a, b in zip(totals, totals[1:]))
    project_area = sum(areas.values())
    sibling_means = {sid: (per_site.get(sid) or {}).get("means", []) for sid in areas}
    project_carbon = 0.0
    for sid, area in areas.items():
        means = sibling_means[sid]
        latest = means[-1] if means else 0.0
        project_carbon += latest * (area / 10000)
    site_carbon = totals[-1] if totals else 0.0
    project_carbon = round(project_carbon, 2)
    total_latest = totals[-1] if totals else 0.0
    first_total = totals[0] if totals else 0.0
    return SiteAnalyticsOut(
        site_id=site.id,
        years=years,
        agb_mean=[round(m, 2) for m in zonal["means"]],
        agb_total=totals,
        change=change,
        hist_year=zonal["hist_year"],
        hist_edges=zonal["hist_edges"],
        hist_counts=zonal["hist_counts"],
        summary={
            "years": years,
            "total_latest": total_latest,
            "change_since_first": round(total_latest - first_total, 2),
            "mean_latest": round(zonal["means"][-1], 2) if zonal["means"] else 0.0,
        },
        site_area_m2=round(site_area, 2),
        project_area_m2=round(project_area, 2),
        area_share_pct=round(100 * site_area / project_area, 1)
        if project_area
        else 0.0,
        project_carbon_total=project_carbon,
        carbon_share_pct=round(100 * site_carbon / project_carbon, 1)
        if project_carbon
        else 0.0,
    )


@router.patch("/{site_id}", response_model=SiteOut)
async def update_site(
    site_id: uuid.UUID,
    payload: SiteUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SiteOut:
    site = await _get_owned_site(site_id, current_user, db)
    target_project_id = site.project_id
    if payload.project_id is not None and payload.project_id != site.project_id:
        await _require_project(payload.project_id, current_user, db)
        target_project_id = payload.project_id
        site.project_id = payload.project_id
    if payload.name is not None:
        await _ensure_site_name_available(
            payload.name, target_project_id, db, exclude_id=site.id
        )
        site.name = payload.name
    if payload.boundary is not None:
        site.boundary = _parse_boundary_or_422(payload.boundary)
        # Boundary edits invalidate cached analytics for this site.
        await db.execute(
            delete(SiteAnalyticsCache).where(SiteAnalyticsCache.site_id == site.id)
        )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Site name already exists in this project",
        ) from None
    await db.refresh(site)
    return await _site_out(db, site)


@router.delete("/{site_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_site(
    site_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    site = await _get_owned_site(site_id, current_user, db)
    await db.delete(site)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
