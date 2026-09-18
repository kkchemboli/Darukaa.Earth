import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import Project, Site, User
from routers.auth import get_current_user
from schemas import ProjectCreate, ProjectOut, ProjectUpdate

router = APIRouter(prefix="/api/projects", tags=["projects"])


def _to_out(project: Project, site_count: int = 0) -> ProjectOut:
    return ProjectOut(
        id=project.id,
        owner_id=project.owner_id,
        name=project.name,
        description=project.description,
        color=project.color,
        site_count=site_count,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


async def _ensure_name_available(
    name: str, user: User, db: AsyncSession, exclude_id: uuid.UUID | None = None
) -> None:
    query = select(Project).where(Project.owner_id == user.id, Project.name == name)
    if exclude_id is not None:
        query = query.where(Project.id != exclude_id)
    existing = (await db.execute(query)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Project name already exists",
        )


async def _get_owned_project(
    project_id: uuid.UUID, user: User, db: AsyncSession
) -> Project:
    project = await db.get(Project, project_id)
    if project is None or project.owner_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    return project


async def _site_counts(
    db: AsyncSession, project_ids: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    if not project_ids:
        return {}
    rows = (
        await db.execute(
            select(Site.project_id, func.count(Site.id))
            .where(Site.project_id.in_(project_ids))
            .group_by(Site.project_id)
        )
    ).all()
    return {project_id: count for project_id, count in rows}


DEFAULT_PROJECTS_LIMIT = 100
MAX_PROJECTS_LIMIT = 500


@router.get("", response_model=list[ProjectOut])
async def list_projects(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=DEFAULT_PROJECTS_LIMIT, ge=1, le=MAX_PROJECTS_LIMIT),
    offset: int = Query(default=0, ge=0),
) -> list[ProjectOut]:
    total = (
        await db.execute(
            select(func.count(Project.id)).where(Project.owner_id == current_user.id)
        )
    ).scalar() or 0
    # Backward compat: no params historically returned everything.
    # We now cap at `limit` and expose the full count so clients can page.
    response.headers["X-Total-Count"] = str(total)
    rows = (
        await db.execute(
            select(Project)
            .where(Project.owner_id == current_user.id)
            .order_by(Project.created_at)
            .limit(limit)
            .offset(offset)
        )
    ).scalars()
    projects = list(rows)
    counts = await _site_counts(db, [p.id for p in projects])
    return [_to_out(project, counts.get(project.id, 0)) for project in projects]


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    await _ensure_name_available(payload.name, current_user, db)
    project = Project(
        owner_id=current_user.id,
        name=payload.name,
        description=payload.description,
        color=payload.color,
    )
    db.add(project)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Project name already exists",
        ) from None
    await db.refresh(project)
    counts = await _site_counts(db, [project.id])
    return _to_out(project, counts.get(project.id, 0))


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    project = await _get_owned_project(project_id, current_user, db)
    counts = await _site_counts(db, [project.id])
    return _to_out(project, counts.get(project.id, 0))


@router.patch("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectOut:
    project = await _get_owned_project(project_id, current_user, db)
    if payload.name is not None:
        await _ensure_name_available(
            payload.name, current_user, db, exclude_id=project.id
        )
        project.name = payload.name
    if payload.description is not None:
        project.description = payload.description
    if payload.color is not None:
        project.color = payload.color
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Project name already exists",
        ) from None
    await db.refresh(project)
    counts = await _site_counts(db, [project.id])
    return _to_out(project, counts.get(project.id, 0))


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    project = await _get_owned_project(project_id, current_user, db)
    await db.delete(project)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
