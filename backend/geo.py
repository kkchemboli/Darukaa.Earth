"""Polygon validation for site boundaries (GeoJSON, WGS84 lon/lat)."""

from shapely.geometry import shape


def parse_boundary(value: object) -> str:
    """Validate a GeoJSON Polygon and return its WKT.

    Raises ValueError with a human-readable message for anything else.
    """
    if not isinstance(value, dict) or value.get("type") != "Polygon":
        raise ValueError("boundary must be a GeoJSON Polygon")
    try:
        geom = shape(value)  # type: ignore[arg-type]
    except Exception as exc:  # shapely raises several types on bad input
        raise ValueError(f"Invalid polygon: {exc}") from exc
    if geom.geom_type != "Polygon":
        raise ValueError("boundary must be a Polygon")
    if geom.is_empty or geom.area == 0:
        raise ValueError("Polygon must have non-zero area")
    if not geom.is_valid:
        raise ValueError("Polygon is not valid (e.g. self-intersecting)")
    return geom.wkt
