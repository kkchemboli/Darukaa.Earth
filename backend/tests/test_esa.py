from pathlib import Path

import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

import esa


def _fixture_tif(path, value=50.0):
    """10x10 uint16 raster over x:[0, 0.1], y:[9.9, 10.0]; block set to value."""
    data = np.zeros((10, 10), dtype=np.uint16)
    data[2:5, 3:6] = value
    transform = from_origin(0.0, 10.0, 0.01, 0.01)
    with rasterio.open(
        str(path),
        "w",
        driver="GTiff",
        height=10,
        width=10,
        count=1,
        dtype="uint16",
        crs="EPSG:4326",
        transform=transform,
    ) as dst:
        dst.write(data, 1)
    return str(path)


BLOCK = {
    # Exactly fixture rows 2-4 x cols 3-5 (pixel centers strictly inside,
    # so rasterization is unambiguous): 9 pixels valued 50.
    "type": "Polygon",
    "coordinates": [
        [[0.03, 9.98], [0.06, 9.98], [0.06, 9.95], [0.03, 9.95], [0.03, 9.98]]
    ],
}


def test_tile_name_upper_edge_rule():
    assert (
        esa.tile_name(77.5, 28.5, 2020)
        == "N30E070_ESACCI-BIOMASS-L4-AGB-MERGED-100m-2020-fv7.0.tif"
    )
    assert (
        esa.tile_name(-122.5, 37.5, 2016)
        == "N40W130_ESACCI-BIOMASS-L4-AGB-MERGED-100m-2016-fv7.0.tif"
    )
    assert (
        esa.tile_name(20.0, -35.0, 2020)
        == "S30E020_ESACCI-BIOMASS-L4-AGB-MERGED-100m-2020-fv7.0.tif"
    )


def test_covering_tiles_single_and_spanning():
    assert esa.covering_tiles((77.0, 28.0, 78.0, 29.0)) == [(70, 20)]
    assert esa.covering_tiles((69.0, 28.0, 71.0, 29.0)) == [(60, 20), (70, 20)]


def test_zonal_stats_from_fixture_raster(tmp_path):
    tif = _fixture_tif(tmp_path / "fix.tif")
    result = esa._read_year(BLOCK, 2020, open_fn=lambda url: rasterio.open(tif))
    year, mean, count = result
    assert year == 2020
    assert count == 9
    assert mean == pytest.approx(50.0)


def test_zonal_empty_outside_raster(tmp_path):
    tif = _fixture_tif(tmp_path / "fix.tif")
    ocean = {
        "type": "Polygon",
        "coordinates": [[[5.0, 5.0], [6.0, 5.0], [6.0, 6.0], [5.0, 5.0]]],
    }
    year, mean, count = esa._read_year(
        ocean, 2020, open_fn=lambda url: rasterio.open(tif)
    )
    assert (mean, count) == (0.0, 0)


def test_fractional_bbox_never_mismatches_mask(tmp_path):
    """Regression: he1-style fractional pixel edges used to IndexError."""
    tif = _fixture_tif(tmp_path / "fix.tif")
    boxes = [
        (0.033, 9.953, 0.057, 9.977),
        (0.031, 9.941, 0.063, 9.974),
        (0.0, 9.9, 0.1, 10.0),
        (0.035, 9.955, 0.055, 9.965),
    ]
    for minx, miny, maxx, maxy in boxes:
        poly = {
            "type": "Polygon",
            "coordinates": [
                [[minx, miny], [maxx, miny], [maxx, maxy], [minx, maxy], [minx, miny]]
            ],
        }
        year, mean, count = esa._read_year(
            poly, 2020, open_fn=lambda url: rasterio.open(tif)
        )
        assert year == 2020
        assert 0.0 <= mean <= 50.0
    # A box strictly containing pixel centers must capture data.
    poly = {
        "type": "Polygon",
        "coordinates": [
            [[0.02, 9.94], [0.07, 9.94], [0.07, 9.98], [0.02, 9.98], [0.02, 9.94]]
        ],
    }
    _, mean, count = esa._read_year(poly, 2020, open_fn=lambda url: rasterio.open(tif))
    assert count > 0
    assert 0.0 < mean <= 50.0


def test_failed_vintage_is_skipped_not_fatal(tmp_path):
    tif = _fixture_tif(tmp_path / "fix.tif")

    def selective_opener(url):
        if "2021" in url:
            raise RuntimeError("transient CEDA failure")
        return rasterio.open(tif)

    out = asyncio_run(esa.zonal(BLOCK, years=[2020, 2021], open_fn=selective_opener))
    assert out["years"] == [2020]
    assert out["means"] == pytest.approx([50.0])
    assert out["hist_year"] == 2020


def test_zonal_aggregates_years_and_histogram(tmp_path):
    tif = _fixture_tif(tmp_path / "fix.tif")
    out = asyncio_run(
        esa.zonal(BLOCK, years=[2020, 2021], open_fn=lambda url: rasterio.open(tif))
    )
    assert out["years"] == [2020, 2021]
    assert out["means"] == pytest.approx([50.0, 50.0])
    assert out["counts"] == [9, 9]
    assert out["hist_year"] == 2021
    assert sum(out["hist_counts"]) == 9
    assert len(out["hist_edges"]) == len(out["hist_counts"]) + 1


def test_local_tile_uses_cache_without_fetch(tmp_path, monkeypatch):
    monkeypatch.setattr(esa, "CACHE_DIR", tmp_path)
    dest = tmp_path / "2020" / esa.tile_name(75, 25, 2020)
    dest.parent.mkdir(parents=True)
    dest.write_bytes(b"fake-tif")
    calls: list = []
    out = esa.local_tile_or_url(
        2020, 70, 20, fetch=lambda url, path: calls.append((url, path))
    )
    assert out == str(dest)
    assert calls == []


def test_local_tile_downloads_on_miss(tmp_path, monkeypatch):
    monkeypatch.setattr(esa, "CACHE_DIR", tmp_path)

    def fake_fetch(url, dest):
        assert url.endswith(".tif")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(b"fake-tif")

    out = esa.local_tile_or_url(2020, 70, 20, fetch=fake_fetch)
    assert Path(out).exists()


def test_local_tile_falls_back_to_range_reads(tmp_path, monkeypatch):
    monkeypatch.setattr(esa, "CACHE_DIR", tmp_path)

    def bad_fetch(url, dest):
        raise RuntimeError("no network")

    out = esa.local_tile_or_url(2020, 70, 20, fetch=bad_fetch)
    assert out.startswith("/vsicurl/")


def asyncio_run(coro):
    import asyncio

    return asyncio.new_event_loop().run_until_complete(coro)
