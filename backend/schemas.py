import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class UserOut(BaseModel):
    id: uuid.UUID
    email: str
    created_at: datetime

    model_config = {"from_attributes": True}


HEX_COLOR_PATTERN = r"^#[0-9a-fA-F]{6}$"


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=2000)
    color: str = Field(default="#3b82f6", pattern=HEX_COLOR_PATTERN)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=2000)
    color: str | None = Field(default=None, pattern=HEX_COLOR_PATTERN)


class ProjectOut(BaseModel):
    id: uuid.UUID
    owner_id: uuid.UUID
    name: str
    description: str
    color: str
    site_count: int = 0
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SiteCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    project_id: uuid.UUID
    boundary: dict


class SiteUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    project_id: uuid.UUID | None = None
    boundary: dict | None = None


class SiteOut(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    name: str
    boundary: dict
    area_m2: float
    created_at: datetime
    updated_at: datetime


class AnalyticsSummary(BaseModel):
    years: list[int]
    total_latest: float
    change_since_first: float
    mean_latest: float


class SiteAnalyticsOut(BaseModel):
    site_id: uuid.UUID
    years: list[int]
    agb_mean: list[float]
    agb_total: list[float]
    change: list[float | None]
    hist_year: int | None
    hist_edges: list[float]
    hist_counts: list[int]
    summary: AnalyticsSummary
    site_area_m2: float
    project_area_m2: float
    area_share_pct: float
    project_carbon_total: float
    carbon_share_pct: float
