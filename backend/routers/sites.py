import json
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from geoalchemy2 import Geography, WKTElement
from geoalchemy2 import functions as geo_func
from sqlalchemy import cast, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

import geo
from database import get_db
from models import Project, Site, User
from routers.auth import get_current_user
from schemas import SiteCreate, SiteOut, SiteUpdate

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


async def _sites_out(db: AsyncSession, sites: list[Site]) -> list[SiteOut]:
    return [await _site_out(db, site) for site in sites]


@router.get("/geojson")
async def sites_geojson(
    project_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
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
    )
    if project_id is not None:
        query = query.where(Site.project_id == project_id)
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
) -> list[SiteOut]:
    query = (
        select(Site)
        .join(Project, Site.project_id == Project.id)
        .where(Project.owner_id == current_user.id)
        .order_by(Site.created_at)
    )
    if project_id is not None:
        query = query.where(Site.project_id == project_id)
    sites = (await db.execute(query)).scalars().all()
    return await _sites_out(db, list(sites))


@router.post("", response_model=SiteOut, status_code=status.HTTP_201_CREATED)
async def create_site(
    payload: SiteCreate,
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
    return await _site_out(db, site)


@router.get("/{site_id}", response_model=SiteOut)
async def get_site(
    site_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SiteOut:
    return await _site_out(db, await _get_owned_site(site_id, current_user, db))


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
