"""ESA CCI Biomass v7 zonal stats over drawn polygons.

No bulk ingest: tiles are read straight from CEDA over HTTP with
``/vsicurl`` windowed reads (only pixels overlapping the polygon cross
the wire). One vintage per thread; results are cached per site in
Postgres by the API layer, so the ~10-20 s cold compute happens once
per polygon.
"""

from __future__ import annotations

import asyncio
import logging
import math
import os
from pathlib import Path

import httpx
import numpy as np
import rasterio
from rasterio.errors import WindowError
from rasterio.features import geometry_mask
from rasterio.windows import Window, from_bounds

log = logging.getLogger(__name__)

BASE_URL = "https://data.ceda.ac.uk/neodc/esacci/biomass/data/agb/maps/v7.0/geotiff"
# v7.0 has no 2013/2014 maps; the gap is shown honestly, not interpolated.
YEARS = [2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012] + list(range(2015, 2025))

HIST_BINS = 12

CACHE_DIR = Path(
    os.getenv("TREEMAP_CACHE_DIR", Path(__file__).parent / "data" / "treemap")
)


def tile_name(lon: float, lat: float, year: int) -> str:
    """Tile filename for a lon/lat. Number is the UPPER edge for latitude."""
    lat0 = math.floor(lat / 10) * 10
    lon0 = math.floor(lon / 10) * 10
    lat_part = f"{'N' if lat0 + 10 >= 0 else 'S'}{abs(lat0 + 10):02d}"
    lon_part = f"{'E' if lon0 >= 0 else 'W'}{abs(lon0):03d}"
    return f"{lat_part}{lon_part}_ESACCI-BIOMASS-L4-AGB-MERGED-100m-{year}-fv7.0.tif"


def tile_url(lon: float, lat: float, year: int) -> str:
    return f"{BASE_URL}/{year}/{tile_name(lon, lat, year)}"


def _fetch_tile(url: str, dest: Path) -> None:
    with httpx.stream("GET", url, follow_redirects=True, timeout=120) as resp:
        resp.raise_for_status()
        dest.parent.mkdir(parents=True, exist_ok=True)
        with open(dest, "wb") as fh:
            for chunk in resp.iter_bytes(chunk_size=1 << 20):
                fh.write(chunk)
    log.info("Cached tile %s (%.1f MB)", dest.name, dest.stat().st_size / 1e6)


def local_tile_or_url(year: int, lon0: int, lat0: int, fetch=None) -> str:
    """Local cached tile path, downloading once; ``/vsicurl`` URL on failure.

    Tiles are shared across all polygons in the region, so the download
    cost is paid once per tile+year (until ephemeral disk resets, which
    just re-triggers a normal download). ``fetch`` injects the downloader
    for tests.
    """
    dest = CACHE_DIR / str(year) / tile_name(lon0 + 5, lat0 + 5, year)
    if dest.exists():
        return str(dest)
    download = fetch or _fetch_tile
    try:
        download(tile_url(lon0 + 5, lat0 + 5, year), dest)
    except Exception as exc:
        log.warning("Tile download failed, falling back to range reads: %r", exc)
        if dest.exists():
            dest.unlink(missing_ok=True)
        return f"/vsicurl/{tile_url(lon0 + 5, lat0 + 5, year)}"
    return str(dest)


def covering_tiles(bbox: tuple[float, float, float, float]) -> list[tuple[int, int]]:
    """Lower-edge (lon0, lat0) tiles overlapped by a (minx, miny, maxx, maxy) box."""
    minx, miny, maxx, maxy = bbox
    tiles = []
    lon0 = math.floor(minx / 10) * 10
    while lon0 <= math.floor((maxx - 1e-9) / 10) * 10:
        lat0 = math.floor(miny / 10) * 10
        while lat0 <= math.floor((maxy - 1e-9) / 10) * 10:
            tiles.append((lon0, lat0))
            lat0 += 10
        lon0 += 10
    return tiles


def _bbox(boundary: dict) -> tuple[float, float, float, float]:
    ring = boundary["coordinates"][0]
    lons = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    return (min(lons), min(lats), max(lons), max(lats))


def _pixels_in_polygon(src, boundary: dict) -> list[np.ndarray]:
    """Read the bbox window and return in-polygon pixel values (one array).

    The window is rounded to integer pixels ONCE and both the read shape
    and the mask shape derive from that same object -- a fractional window
    read rounds up while ``int()`` truncates, which used to produce
    mismatched shapes and an IndexError downstream.
    """
    minx, miny, maxx, maxy = _bbox(boundary)
    window = from_bounds(minx, miny, maxx, maxy, src.transform)
    # Clip to the raster extent (the bbox may hang over the edge).
    try:
        window = window.intersection(Window(0, 0, src.width, src.height))
    except WindowError:
        return []
    window = window.round_offsets().round_lengths()
    try:
        window = window.intersection(Window(0, 0, src.width, src.height))
    except WindowError:
        return []
    if window.width <= 0 or window.height <= 0:
        return []
    try:
        data = src.read(1, window=window)
    except (WindowError, ValueError):
        return []
    height, width = int(window.height), int(window.width)
    if data.shape != (height, width):
        # Defensive: never index with a mismatched mask.
        log.warning("Read shape %s != window shape (%d, %d)", data.shape, height, width)
        return []
    inside = geometry_mask(
        [boundary],
        out_shape=(height, width),
        transform=src.window_transform(window),
        invert=True,
    )
    flat = np.asarray(data[inside], dtype=np.float64).ravel()
    return [flat] if flat.size else []


def _read_year(
    boundary: dict, year: int, open_fn=None, fetch=None
) -> tuple[int, float, int]:
    """Return (year, mean AGB Mg/ha, pixel count) for one vintage.

    ``open_fn`` injects the raster opener (real ``rasterio.open`` in prod,
    a fixture-backed stub in tests) so no network is needed to test.
    Without ``open_fn``, tiles resolve through the local disk cache.
    """
    bbox = _bbox(boundary)
    opener = open_fn or rasterio.open
    values: list[np.ndarray] = []
    for lon0, lat0 in covering_tiles(bbox):
        if open_fn is not None:
            url = f"/vsicurl/{tile_url(lon0 + 5, lat0 + 5, year)}"
        else:
            url = local_tile_or_url(year, lon0, lat0, fetch=fetch)
        with opener(url) as src:
            values.extend(_pixels_in_polygon(src, boundary))
    if not values:
        return year, 0.0, 0
    pixels = np.concatenate(values)
    return year, float(pixels.mean()), int(pixels.size)


def _histogram(
    boundary: dict, year: int, open_fn=None, fetch=None
) -> tuple[list[float], list[int]]:
    """Value distribution for one vintage (latest year with data)."""
    opener = open_fn or rasterio.open
    values: list[np.ndarray] = []
    for lon0, lat0 in covering_tiles(_bbox(boundary)):
        if open_fn is not None:
            url = f"/vsicurl/{tile_url(lon0 + 5, lat0 + 5, year)}"
        else:
            url = local_tile_or_url(year, lon0, lat0, fetch=fetch)
        with opener(url) as src:
            values.extend(_pixels_in_polygon(src, boundary))
    if not values:
        return [], []
    pixels = np.concatenate(values)
    top = float(pixels.max()) or 1.0
    counts, edges = np.histogram(pixels, bins=HIST_BINS, range=(0.0, top))
    return [round(float(e), 2) for e in edges], [int(c) for c in counts]


async def zonal(
    boundary: dict, years: list[int] | None = None, open_fn=None, fetch=None
) -> dict:
    """Concurrent per-vintage means + histogram for the latest data year.

    A failed vintage (corrupt tile, transient CEDA error) is excluded with
    an honest gap instead of failing the whole request.
    """
    years = years if years is not None else YEARS
    results = await asyncio.gather(
        *(
            asyncio.to_thread(_read_year, boundary, year, open_fn, fetch)
            for year in years
        ),
        return_exceptions=True,
    )
    ok: list[tuple[int, float, int]] = []
    for year, result in zip(years, results):
        if isinstance(result, BaseException):
            log.warning("Skipping vintage %d: %r", year, result)
            continue
        ok.append(result)
    means = {year: mean for year, mean, _ in ok}
    counts = {year: count for year, _, count in ok}
    kept = [year for year in years if year in means]
    hist_year = next((year for year in reversed(kept) if counts.get(year, 0)), None)
    edges, hist = (
        _histogram(boundary, hist_year, open_fn, fetch) if hist_year else ([], [])
    )
    return {
        "years": kept,
        "means": [means[year] for year in kept],
        "counts": [counts[year] for year in kept],
        "hist_year": hist_year,
        "hist_edges": edges,
        "hist_counts": hist,
    }
