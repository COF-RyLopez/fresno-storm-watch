"""Prepare daily NOAA SNODAS snowpack maps and reservoir-watershed totals for Command.

SNODAS is a modeled 1 km estimate, valid once a day at 06:00 UTC and usually posted about eight hours later.
Each run republishes the days already on the site and downloads only the days that are missing.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import gzip
import hashlib
import io
import json
import logging
import math
import os
from pathlib import Path
import re
import tarfile
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import numpy as np
from PIL import Image

LOG = logging.getLogger("snodas")
ARCHIVE = "https://noaadata.apps.nsidc.org/NOAA/G02158/masked"
PUBLISHED = "https://cof-rylopez.github.io/fresno-storm-watch/data/snodas/"
WATERSHEDS = Path(__file__).resolve().parents[1] / "site/data/reservoir-watersheds.geojson"
SCHEMA = 1
DAYS = 7
BOUNDS = (-122.0, 35.0, -117.0, 40.0)  # west, south, east, north; whole SNODAS cells
WIDTH = 1200
MAX_TAR = 60 * 1024 * 1024
MAX_GRID = 64 * 1024 * 1024
PRODUCTS = {"1034": ("water", "Modeled snow water equivalent, total of snow layers"),
            "1036": ("depth", "Modeled snow layer thickness, total of snow layers")}
MEMBER = re.compile(r"us_ssmv1(1034|1036)tS__T0001TTNATS(\d{8})05HP001\.(dat|txt)\.gz")
IMAGE = re.compile(r"(change|water)-\d{8}-[a-f0-9]{16}\.png")
MIN_COVERAGE = .99
MM_PER_INCH = 25.4
M3_PER_ACRE_FOOT = 1233.48184
# (lower limit in inches, label, color). Losses are orange, gains blue, little or no change gray.
CHANGE_BANDS = [
    (-math.inf, "−12 or more", "#b3470b"), (-12, "−12 to −6", "#e07b2e"), (-6, "−6 to −1", "#f5bd85"),
    (-1, "Within 1", "#b4b8ba"),
    (1, "+1 to +6", "#a9d0f5"), (6, "+6 to +12", "#5fa3e6"), (12, "+12 to +24", "#2f6fd0"), (24, "+24 or more", "#1d3fa0"),
]
WATER_BANDS = [
    (0, "Under 2", "#d6e8fa"), (2, "2 to 5", "#a9d0f5"), (5, "5 to 10", "#7ab5ee"),
    (10, "10 to 20", "#4a8bdd"), (20, "20 to 30", "#2f62c4"), (30, "30 or more", "#1d3fa0"),
]


def read(url: str, limit: int) -> bytes:
    with urlopen(Request(url, headers={"User-Agent": "Fresno-Storm-Watch/1.0"}), timeout=60) as response:
        payload = response.read(limit + 1)
    if len(payload) > limit:
        raise ValueError(f"Response too large: {url}")
    return payload


def parse_header(text: str) -> dict[str, str]:
    return {key.strip(): value.strip() for key, _, value in (line.partition(":") for line in text.splitlines())}


def decode(raw: bytes, header: dict[str, str], day: date, description: str) -> np.ndarray:
    """Return the grid cropped to BOUNDS in millimetres, NaN where SNODAS has no value."""
    stamp = [int(header[f"Start {part}"]) for part in ("year", "month", "day", "hour")]
    if (header["Description"] != description or header["Data units"] != "Meters / 1000.000000"
            or header["Data bytes per pixel"] != "2" or float(header["Data slope"]) != 1
            or float(header["Data intercept"]) != 0 or stamp != [day.year, day.month, day.day, 6]):
        raise ValueError("SNODAS header contract changed")
    rows, columns = int(header["Number of rows"]), int(header["Number of columns"])
    if len(raw) != rows * columns * 2:
        raise ValueError("SNODAS grid is incomplete")
    size = float(header["X-axis resolution"])
    left = float(header["Minimum x-axis coordinate"])
    top = float(header["Maximum y-axis coordinate"])
    west, south, east, north = BOUNDS
    edges = [(west - left) / size, (east - left) / size, (top - north) / size, (top - south) / size]
    x0, x1, y0, y1 = (round(edge) for edge in edges)
    if any(abs(edge - round(edge)) > .01 for edge in edges) or x0 < 0 or y0 < 0 or x1 > columns or y1 > rows:
        raise ValueError("SNODAS grid no longer lines up with the map extent")
    grid = np.frombuffer(raw, dtype=">i2").reshape(rows, columns)[y0:y1, x0:x1].astype(np.float32)
    grid[grid == float(header["No data value"])] = np.nan
    if np.nanmin(grid) < 0:
        raise ValueError("SNODAS grid has negative snow")
    return grid


def read_tar(payload: bytes, day: date) -> dict[str, np.ndarray]:
    parts: dict[tuple[str, str], bytes] = {}
    with tarfile.open(fileobj=io.BytesIO(payload)) as archive:
        for member in archive:
            match = MEMBER.fullmatch(member.name.removeprefix("./"))
            if not match or match[2] != f"{day:%Y%m%d}" or not member.isfile():
                continue
            with gzip.open(archive.extractfile(member)) as stream:
                data = stream.read(MAX_GRID + 1)
            if len(data) > MAX_GRID:
                raise ValueError("SNODAS grid too large")
            parts[match[1], match[3]] = data
    return {name: decode(parts[code, "dat"], parse_header(parts[code, "txt"].decode("ascii")), day, description)
            for code, (name, description) in PRODUCTS.items()}


def fetch_day(day: date) -> dict[str, np.ndarray] | None:
    """None when NSIDC has not posted this day."""
    try:
        payload = read(f"{ARCHIVE}/{day:%Y}/{day:%m_%b}/SNODAS_{day:%Y%m%d}.tar", MAX_TAR)
    except HTTPError as error:
        if error.code == 404:
            return None
        raise
    return read_tar(payload, day)


def cell_centers(shape: tuple[int, int]) -> tuple[np.ndarray, np.ndarray]:
    rows, columns = shape
    west, south, east, north = BOUNDS
    return (west + (np.arange(columns) + .5) * (east - west) / columns,
            north - (np.arange(rows) + .5) * (north - south) / rows)


def cell_areas(shape: tuple[int, int]) -> np.ndarray:
    """Square metres per cell, one value per row (WGS84 ellipsoid)."""
    rows, columns = shape
    _, latitude = cell_centers(shape)
    phi = np.radians(latitude)
    a, e2 = 6378137.0, 0.00669437999014
    w = 1 - e2 * np.sin(phi) ** 2
    dx, dy = math.radians((BOUNDS[2] - BOUNDS[0]) / columns), math.radians((BOUNDS[3] - BOUNDS[1]) / rows)
    return (a * np.cos(phi) / np.sqrt(w) * dx) * (a * (1 - e2) / w ** 1.5 * dy)


def polygon_mask(geometry: dict, shape: tuple[int, int]) -> np.ndarray:
    """Cells whose center is inside the polygon (even-odd, so holes are excluded)."""
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    longitude, latitude = cell_centers(shape)
    mask = np.zeros(shape, dtype=bool)
    for polygon in polygons:
        for ring in polygon:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                rows = np.flatnonzero((latitude < y1) != (latitude < y2))
                if rows.size:
                    crossing = x1 + (latitude[rows] - y1) * (x2 - x1) / (y2 - y1)
                    mask[rows] ^= longitude[None, :] < crossing[:, None]
    return mask


def basin_totals(water: np.ndarray, previous: np.ndarray | None, masks: dict[str, np.ndarray]) -> dict[str, dict | None]:
    """Snow water per watershed. SNODAS leaves the reservoir surface itself blank; larger gaps are reported as null."""
    areas = np.broadcast_to(cell_areas(water.shape)[:, None], water.shape)
    result = {}
    for basin, mask in masks.items():
        known = mask & np.isfinite(water)
        if known.sum() < mask.sum() * MIN_COVERAGE:
            result[basin] = None
            continue
        area = areas[known]
        volume = float((water[known] / 1000 * area).sum())
        change = None
        if previous is not None and np.isfinite(previous[known]).all():
            change = round((volume - float((previous[known] / 1000 * area).sum())) / M3_PER_ACRE_FOOT)
        result[basin] = {
            "waterAcreFeet": round(volume / M3_PER_ACRE_FOOT),
            "changeAcreFeet": change,
            "meanWaterInches": round(volume / float(area.sum()) * 1000 / MM_PER_INCH, 2),
            "snowCoveredPercent": round(100 * float(area[water[known] > 0].sum() / area.sum())),
        }
    return result


def classify(inches: np.ndarray, bands: list[tuple], shown: np.ndarray) -> np.ndarray:
    rgba = np.zeros((*inches.shape, 4), dtype=np.uint8)
    for lower, _, color in bands:
        rgba[shown & (inches >= lower)] = (*bytes.fromhex(color[1:]), 255)
    return rgba


def change_image(depth: np.ndarray, previous: np.ndarray) -> np.ndarray:
    """Clear where neither day has snow or a value is missing."""
    shown = np.isfinite(depth) & np.isfinite(previous) & ((depth > 0) | (previous > 0))
    return classify((depth - previous) / MM_PER_INCH, CHANGE_BANDS, shown)


def water_image(water: np.ndarray) -> np.ndarray:
    return classify(water / MM_PER_INCH, WATER_BANDS, np.isfinite(water) & (water > 0))


def to_mercator(rgba: np.ndarray) -> np.ndarray:
    """Nearest-cell resample from equal latitude steps to Web Mercator rows, which both maps draw."""
    _, south, _, north = BOUNDS
    y = lambda latitude: math.asinh(math.tan(math.radians(latitude)))
    height = round(WIDTH * (y(north) - y(south)) / math.radians(BOUNDS[2] - BOUNDS[0]))
    steps = y(north) - (np.arange(height) + .5) * (y(north) - y(south)) / height
    rows = ((north - np.degrees(np.arctan(np.sinh(steps)))) / (north - south) * rgba.shape[0]).astype(int)
    columns = ((np.arange(WIDTH) + .5) / WIDTH * rgba.shape[1]).astype(int)
    return rgba[rows][:, columns]


def save_image(output: Path, kind: str, day: date, rgba: np.ndarray) -> str:
    stream = io.BytesIO()
    Image.fromarray(to_mercator(rgba)).quantize(16).save(stream, format="PNG", optimize=True)
    payload = stream.getvalue()
    name = f"{kind}-{day:%Y%m%d}-{hashlib.sha256(payload).hexdigest()[:16]}.png"
    write(output / name, payload)
    return name


def write(path: Path, payload: bytes) -> None:
    temp = path.with_suffix(".tmp")
    temp.write_bytes(payload)
    os.replace(temp, path)


def published_days(output: Path) -> dict[str, dict]:
    """Copy still-current days from the live site after checking each image against the hash in its name."""
    try:
        manifest = json.loads(read(PUBLISHED + "latest.json", 200_000))
    except (OSError, ValueError) as error:
        LOG.info("No published snowpack to reuse: %s", error)
        return {}
    if manifest.get("schemaVersion") != SCHEMA or tuple(manifest.get("bounds", ())) != BOUNDS:
        return {}
    kept = {}
    for entry in manifest["days"]:
        try:
            for name in filter(None, (entry["change"], entry["water"])):
                payload = read(PUBLISHED + name, 2_000_000)
                if not IMAGE.fullmatch(name) or hashlib.sha256(payload).hexdigest()[:16] != name[-20:-4]:
                    raise ValueError("image does not match its manifest")
                write(output / name, payload)
            kept[entry["date"]] = entry
        except (OSError, ValueError, KeyError, TypeError) as error:
            LOG.info("Published snowpack day not reused: %s", error)
    return kept


def collect(output: Path, reuse: bool) -> None:
    output.mkdir(parents=True, exist_ok=True)
    today = datetime.now(timezone.utc).date()
    wanted = [today - timedelta(days=offset) for offset in range(DAYS)]
    days = {key: value for key, value in (published_days(output) if reuse else {}).items()
            if key in {day.isoformat() for day in wanted}}
    features = json.loads(WATERSHEDS.read_text(encoding="utf-8"))["features"]
    masks: dict[str, np.ndarray] = {}

    # A day is unfinished when it is absent, or when it was published before the day ahead of it was available.
    unfinished = [day for day in wanted if not (days.get(day.isoformat()) or {}).get("change")]
    needed = {day - timedelta(days=offset) for day in unfinished for offset in (0, 1)}

    def attempt(day: date) -> dict[str, np.ndarray] | None:
        try:
            return fetch_day(day)
        except (OSError, ValueError, KeyError, EOFError, tarfile.TarError) as error:
            LOG.warning("SNODAS %s unavailable: %s", day, error)
            return None

    with ThreadPoolExecutor(max_workers=3) as pool:
        grids = dict(zip(sorted(needed), pool.map(attempt, sorted(needed))))
    for day in unfinished:
        grid, previous = grids[day], grids[day - timedelta(days=1)]
        if grid is None or (previous is None and day.isoformat() in days):
            continue
        shape = grid["water"].shape
        masks = masks or {f["properties"]["reservoir"]: polygon_mask(f["geometry"], shape) for f in features}
        days[day.isoformat()] = {
            "date": day.isoformat(),
            "valid": f"{day.isoformat()}T06:00:00Z",
            "change": save_image(output, "change", day, change_image(grid["depth"], previous["depth"])) if previous else None,
            "water": save_image(output, "water", day, water_image(grid["water"])),
            "basins": basin_totals(grid["water"], previous["water"] if previous else None, masks),
        }
    if not days:
        raise ValueError("No SNODAS day from the last week is available")
    ordered = [days[key] for key in sorted(days)]
    legend = lambda bands: [{"label": label, "color": color} for _, label, color in bands]
    manifest = {"schemaVersion": SCHEMA, "source": "https://nsidc.org/data/g02158", "bounds": BOUNDS,
                "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "days": ordered,
                "legend": {"change": legend(CHANGE_BANDS), "water": legend(WATER_BANDS)}}
    write(output / "latest.json", json.dumps(manifest, ensure_ascii=False).encode())
    retained = {entry[kind] for entry in ordered for kind in ("change", "water")}
    for old in output.glob("*.png"):
        if IMAGE.fullmatch(old.name) and old.name not in retained:
            old.unlink()
    LOG.info("SNODAS snowpack: %d days through %s; %s", len(ordered), ordered[-1]["date"], ordered[-1]["basins"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("site/data/snodas"))
    parser.add_argument("--reuse-published", action="store_true")
    options = parser.parse_args()
    collect(options.output, options.reuse_published)
