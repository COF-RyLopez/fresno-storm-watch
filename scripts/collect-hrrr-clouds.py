"""Publish regional HRRR forecast cloud volumes and matched 10 m winds (Python 3.12+)."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import gzip
from hashlib import sha256
import json
import logging
from pathlib import Path
import re
from urllib.request import Request, urlopen

import gribberish
import numpy as np
from pyproj import Transformer

SOURCE = "https://noaa-hrrr-bdp-pds.s3.amazonaws.com"
OUTPUT = Path(__file__).resolve().parents[1] / "site/data/hrrr-clouds"
# HRRR's own terrain-following levels, finest near the ground, so shallow valley fog survives. Level 40 is above
# 16 km everywhere here, so the top 10 are skipped. The approach (native levels, 23% weight for cloud ice, separate rain and snow) follows
# Local Weather View by Neil Gordon (MIT, https://github.com/tehoro/local-weather-view).
NATIVE = range(1, 41)
LEVEL_NAMES = {f"{level} hybrid level": level for level in NATIVE}
NAMES = {"CLWMR": "CLMR"}  # the inventory and the decoder name cloud water differently
WATER = ("CLMR", "CIMIXR", "RWMR", "SNMR", "GRLE")
CLOUD_ICE_WEIGHT = .23
# Output layers above sea level, thin where fog and stratus sit: (base m, top m, layers).
# site/lib/forecast-cloud-volume.js holds the same table.
BANDS = ((0, 2_000, 40), (2_000, 8_000, 40), (8_000, 16_000, 20))
CENTERS = np.concatenate([base + (np.arange(count) + .5) * (top - base) / count for base, top, count in BANDS])
CHANNELS = ("cloud", "rain", "snow")
SHAPE = (len(CENTERS), 96, 104)
HEIGHT = 16_000
RADIUS = 6378137
CLOUD_PATH = 1.  # g/m2 overhead
FOG_WATER = .017  # g/m3 at the ground
BOUNDS = (-121.5, 35.5, -117.7, 38.65)
# California and the ocean beside it, for the 3D map only: the same number of cells, each about 12 km across, so the clouds
# around the county do not stop at the edge of the detailed box.
WIDE_BOUNDS = (-125.5, 32., -113., 42.5)
WIDE_SAMPLES = 4  # each wide cell averages 4 x 4 points of the 3 km model
HOURS = range(1, 13)
MAX_MESSAGE = 6_000_000
WIND_LEVEL = "10 m above ground"
WIND_FIELDS = (("UGRD", WIND_LEVEL), ("VGRD", WIND_LEVEL))
OUTPUT_VERSION = 3
MAX_FRAME = 1_000_000
LOG = logging.getLogger(__name__)


def read(url: str, limit: int, byte_range: tuple[int, int] | None = None) -> bytes:
    headers = {"Range": f"bytes={byte_range[0]}-{byte_range[1]}"} if byte_range else {}
    with urlopen(Request(url, headers=headers), timeout=18) as response:
        if byte_range and (response.status != 206 or
                           not response.headers.get("Content-Range", "").startswith(
                               f"bytes {byte_range[0]}-{byte_range[1]}/")):
            raise ValueError("Unexpected NOAA byte range")
        data = response.read(limit + 1)
    if len(data) > limit or (byte_range and len(data) != byte_range[1] - byte_range[0] + 1):
        raise ValueError("Unexpected NOAA response length")
    return data


def download(cycle: datetime, hour: int) -> tuple[str, dict]:
    date, clock = cycle.strftime("%Y%m%d"), cycle.strftime("%H")
    url = f"{SOURCE}/hrrr.{date}/conus/hrrr.t{clock}z.wrfnatf{hour:02d}.grib2"
    records = [line.split(":") for line in read(url + ".idx", 200_000).decode().splitlines()]
    ranges = {}
    for row, next_row in zip(records, records[1:]):
        variable, level = row[3:5]
        variable = NAMES.get(variable, variable)
        if ((level in LEVEL_NAMES and variable in ("HGT", *WATER))
                or (variable, level) == ("HGT", "surface")
                or (variable, level) in WIND_FIELDS):
            ranges[variable, level] = (int(row[1]), int(next_row[1]) - 1)
    expected = {(variable, level) for variable in ("HGT", *WATER) for level in LEVEL_NAMES}
    if not (expected | {("HGT", "surface")}).issubset(ranges):
        raise ValueError("HRRR cloud field inventory is incomplete")
    return url, ranges


def region_grid(limits=BOUNDS, samples=1) -> tuple[list[float], tuple[np.ndarray, np.ndarray]]:
    west, south, east, north = limits
    project = Transformer.from_crs(4326, 3857, always_xy=True)
    xmin, ymin = project.transform(west, south)
    xmax, ymax = project.transform(east, north)
    rows, columns = SHAPE[1] * samples, SHAPE[2] * samples
    x = xmin + (np.arange(columns) + .5) * (xmax - xmin) / columns
    y = ymin + (np.arange(rows) + .5) * (ymax - ymin) / rows
    grid_x, grid_y = np.meshgrid(x, y)
    return [xmin, ymin, xmax, ymax], (grid_x, grid_y)


def air_density(height: np.ndarray) -> np.ndarray:
    """U.S. Standard Atmosphere density (kg/m3) by altitude: within a few percent of the model, far fewer downloads."""
    troposphere = 1.225 * np.maximum(1 - 2.25577e-5 * np.minimum(height, 11_000), 0) ** 4.2559
    return troposphere * np.exp(-np.maximum(height - 11_000, 0) / 6_341.6)


def encode(mass: np.ndarray) -> np.ndarray:
    """Pack g/m3 on a log scale: 255 is about 34 g/m3, 1 is about 0.000005; under 0.0005 g/m3 becomes zero."""
    packed = np.rint(20 * np.log1p(1e4 * np.maximum(mass, 0))).clip(0, 255)
    return np.where(mass < 5e-4, 0, packed).astype("uint8")


def pack(cells: np.ndarray) -> bytes:
    """Store each layer as the change from the layer below (modulo 256), which gzips about 30% smaller."""
    return np.diff(cells, axis=1, prepend=np.uint8(0)).astype("uint8").tobytes()


def water_volumes(fields: dict) -> np.ndarray:
    """Cloud, rain and snow (g/m3, packed) at the output layers, from native levels, as [channel, z, y, x].

    Values between two native levels are linear in height. The lowest level continues down to and below the model ground,
    because the map's finer terrain dips under it. Nothing is drawn above the top native level.
    """
    terrain = fields["HGT", "surface"]
    heights = np.stack([fields["HGT", level] for level in LEVEL_NAMES])
    if not np.isfinite(terrain).all() or not np.isfinite(heights).all() or not (np.diff(heights, axis=0) > 0).all():
        raise ValueError("Regional model heights missing or out of order")
    if np.abs(heights[0] - terrain).max() > 100:
        raise ValueError("Lowest model level is not at the ground")
    water = {name: np.stack([fields[name, level] for level in LEVEL_NAMES]) for name in WATER}
    if not all(np.isfinite(values).all() for values in water.values()):
        raise ValueError("Regional model water fields missing")
    ratios = (water["CLMR"] + CLOUD_ICE_WEIGHT * water["CIMIXR"], water["RWMR"], water["SNMR"] + water["GRLE"])
    mass = np.stack([1000 * air_density(heights) * np.maximum(ratio, 0) for ratio in ratios])
    out = np.zeros((len(CHANNELS), *SHAPE[:1], *terrain.shape), dtype=np.float32)
    for index, z in enumerate(CENTERS):
        upper = (heights < z).sum(axis=0)  # first native level at or above z
        low, high = np.maximum(upper - 1, 0)[None], np.minimum(upper, len(heights) - 1)[None]
        bottom, top = np.take_along_axis(heights, low, 0)[0], np.take_along_axis(heights, high, 0)[0]
        fraction = np.where(top > bottom, (z - bottom) / np.where(top > bottom, top - bottom, 1), 0)
        for channel, values in enumerate(mass):
            a, b = np.take_along_axis(values, low, 0)[0], np.take_along_axis(values, high, 0)[0]
            out[channel, index] = np.where(upper == len(heights), 0, a + fraction * (b - a))
    cells = encode(out).astype("uint16")
    # Steps of about 5% for cloud and 20% for rain and snow keep a storm hour near 450 KB.
    cells[0], cells[1:] = (cells[0] + 1) // 2 * 2, (cells[1:] + 2) // 4 * 4
    return np.minimum(cells, 252).astype("uint8")


def county_mask(grid: tuple[np.ndarray, np.ndarray], geoid: str = "06019") -> np.ndarray:
    """Output cells whose centre is inside the county outline the maps draw (even-odd rule over its rings)."""
    features = json.loads((OUTPUT.parent / "counties.geojson").read_text(encoding="utf-8"))["features"]
    shape = next(f["geometry"] for f in features if f["properties"]["GEOID"] == geoid)
    rings = shape["coordinates"] if shape["type"] == "Polygon" else [r for part in shape["coordinates"] for r in part]
    x, y = np.degrees(grid[0] / RADIUS), np.degrees(np.arctan(np.sinh(grid[1] / RADIUS)))
    inside = np.zeros(x.shape, dtype=bool)
    for ring in rings:
        points = np.asarray(ring, dtype=float)[:, :2]
        for (x1, y1), (x2, y2) in zip(points[:-1], points[1:]):
            if y1 != y2:
                inside ^= ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
    if not inside.any():
        raise ValueError("County outline is outside the cloud grid")
    return inside


def sky_summary(fields: dict, county: np.ndarray) -> dict:
    """Shares of the county with cloud overhead, and with fog (cloud at the lowest model level), so a map with nothing on
    it can be called clear. CLOUD_PATH is thin but visible cloud; FOG_WATER cuts visibility to about 1 km (Kunkel 1984)."""
    heights = np.stack([fields["HGT", level] for level in LEVEL_NAMES])
    water = np.stack([fields["CLMR", level] + CLOUD_ICE_WEIGHT * fields["CIMIXR", level] for level in LEVEL_NAMES])
    mass = 1000 * air_density(heights) * np.maximum(water, 0)
    path = ((mass[1:] + mass[:-1]) / 2 * np.diff(heights, axis=0)).sum(axis=0)
    ground = 1000 * air_density(heights[0]) * np.maximum(fields["CLMR", next(iter(LEVEL_NAMES))], 0)
    return {"cloud": round(float((path[county] >= CLOUD_PATH).mean()), 3),
            "fog": round(float((ground[county] >= FOG_WATER).mean()), 3)}


def grid_relative_wind(data: bytes) -> bool:
    """Read the vector convention from GRIB2 Lambert grid template 3.30, octet 47."""
    offset = 16
    while offset + 5 <= len(data):
        length = int.from_bytes(data[offset:offset + 4], "big")
        if length < 5 or offset + length > len(data):
            break
        if data[offset + 4] == 3:
            if length != 81 or data[offset + 12:offset + 14] != b"\x00\x1e":
                break
            return bool(data[offset + 46] & 8)
        offset += length
    raise ValueError("Unsupported HRRR wind grid")


def projected_wind(u: np.ndarray, v: np.ndarray, native_crs: str,
                   grid: tuple[np.ndarray, np.ndarray], grid_relative: bool) -> bytes:
    """Rotate model winds into projected east/north displacement per second."""
    x, y = grid
    if not np.isfinite(u).all() or not np.isfinite(v).all() or np.max(np.hypot(u, v)) > 120:
        raise ValueError("Invalid regional HRRR wind")
    if grid_relative:
        forward = Transformer.from_crs(3857, native_crs, always_xy=True)
        inverse = Transformer.from_crs(native_crs, 3857, always_xy=True)
        nx, ny = forward.transform(x, y)
        x1, y1 = inverse.transform(nx + 10, ny)
        x2, y2 = inverse.transform(nx, ny + 10)
        x0, y0 = inverse.transform(nx, ny)
        vx = (u * (x1 - x0) + v * (x2 - x0)) / 10
        vy = (u * (y1 - y0) + v * (y2 - y0)) / 10
    else:
        # EPSG:3857 has east/north axes and a latitude-dependent map scale.
        scale = np.cosh(y / RADIUS)
        vx, vy = u * scale, v * scale
    vectors = np.stack((vx, vy), axis=-1)
    if not np.isfinite(vectors).all() or np.max(np.abs(vectors)) > 200:
        raise ValueError("Invalid projected HRRR wind")
    return np.rint(vectors * 100).astype("<i2").tobytes()


class Sampler:
    """Bilinear sampling of HRRR's Lambert grid at the output cells; the weights are shared by every field."""

    def __init__(self, meta, grid: tuple[np.ndarray, np.ndarray]):
        self.proj = meta.proj
        tx, ty = Transformer.from_crs(3857, meta.proj, always_xy=True).transform(*grid)
        x, y = (np.asarray(axis) for axis in meta.xy())
        column, row = np.interp(tx, x, np.arange(len(x))), np.interp(ty, y, np.arange(len(y)))
        if tx.min() < x[0] or tx.max() > x[-1] or ty.min() < y[0] or ty.max() > y[-1]:
            raise ValueError("Region falls outside the HRRR grid")
        self.x = np.minimum(column.astype(int), len(x) - 2)
        self.y = np.minimum(row.astype(int), len(y) - 2)
        self.fx, self.fy = column - self.x, row - self.y

    def __call__(self, values: np.ndarray) -> np.ndarray:
        x, y, fx, fy = self.x, self.y, self.fx, self.fy
        return ((values[y, x] * (1 - fx) + values[y, x + 1] * fx) * (1 - fy)
                + (values[y + 1, x] * (1 - fx) + values[y + 1, x + 1] * fx) * fy)


def block_mean(values: np.ndarray, size: int = WIDE_SAMPLES) -> np.ndarray:
    rows, columns = values.shape
    return values.reshape(rows // size, size, columns // size, size).mean(axis=(1, 3))


def save_volume(stem: str, fields: dict, wind: bytes = b"") -> dict:
    cells = water_volumes(fields)
    terrain = np.rint(fields["HGT", "surface"]).astype("<i2")
    body = gzip.compress(pack(cells) + terrain.tobytes() + wind, mtime=0)
    checksum = sha256(body).hexdigest()
    name = f"{stem}-{checksum[:12]}.gz"
    (OUTPUT / name).write_bytes(body)
    LOG.info("HRRR clouds %s, %s bytes, %s occupied cells", name, len(body), np.count_nonzero(cells))
    return {"file": name, "sha256": checksum, "bytes": len(body)}


def collect_frame(cycle: datetime, hour: int, grid: tuple[np.ndarray, np.ndarray], pool: ThreadPoolExecutor,
                  county: np.ndarray, wide_grid: tuple[np.ndarray, np.ndarray]) -> dict:
    url, ranges = download(cycle, hour)
    valid = cycle + timedelta(hours=hour)
    first = read(url, MAX_MESSAGE, ranges["HGT", "surface"])
    surface = gribberish.parse_grib_message_metadata(first, 0)
    sample, wide_sample = Sampler(surface, grid), Sampler(surface, wide_grid)

    def field(key: tuple[str, str]) -> tuple[np.ndarray, str, bool | None, np.ndarray | None]:
        variable, level = key
        data = read(url, MAX_MESSAGE, ranges[key])
        meta = gribberish.parse_grib_message_metadata(data, 0)
        units = {"HGT": "gpm", "UGRD": "ms-1", "VGRD": "ms-1"}.get(variable, "kgkg-1")
        level_type = {"surface": "ground or water surface", WIND_LEVEL: "specific height level above ground"}
        level_value = 10 if level == WIND_LEVEL else LEVEL_NAMES.get(level, 0)
        if (meta.reference_date != cycle or meta.forecast_date != valid
                or NAMES.get(meta.var_abbrev, meta.var_abbrev) != variable or meta.units != units
                or meta.grid_shape != (1059, 1799)
                or meta.level_value != level_value
                or meta.level_type != level_type.get(level, "hybrid level")
                or meta.proj != sample.proj):
            raise ValueError(f"HRRR field metadata changed for {key}")
        values = gribberish.parse_grib_array(data, 0).reshape(meta.grid_shape)
        relative = grid_relative_wind(data) if level == WIND_LEVEL else None
        wide = None if level == WIND_LEVEL else block_mean(wide_sample(values))
        return sample(values), meta.proj, relative, wide

    cloud_keys = [key for key in ranges if key not in WIND_FIELDS]
    results = dict(zip(cloud_keys, pool.map(field, cloud_keys)))
    fields = {key: result[0] for key, result in results.items()}
    wind = b""
    try:
        if not all(key in ranges for key in WIND_FIELDS):
            raise ValueError("10 m wind fields missing from the run")
        (u, crs, relative, _), (v, v_crs, v_relative, _) = pool.map(field, WIND_FIELDS)
        if crs != v_crs or relative != v_relative:
            raise ValueError("Wind axes differ between components")
        wind = projected_wind(u, v, crs, grid, bool(relative))
    except (OSError, ValueError) as error:
        LOG.warning("HRRR %s +%dh wind unavailable: %s", cycle, hour, error)
    stem = f"{cycle:%Y%m%d%H}-f{hour:02d}"
    return {**save_volume(stem, fields, wind), "lead": hour, "valid": valid.isoformat(), "wind": bool(wind),
            "sky": sky_summary(fields, county),
            "wide": save_volume(f"{stem}-wide", {key: result[3] for key, result in results.items()})}


def save_manifest(manifest: dict) -> None:
    temporary = OUTPUT / "latest.json.tmp"
    temporary.write_text(json.dumps(manifest), encoding="utf-8")
    temporary.replace(OUTPUT / "latest.json")


def reuse_snapshot(url: str, manifest: dict, cycle: datetime, bounds: list[float]) -> None:
    prior_bounds = manifest["bounds3857"]
    if (manifest["version"] != OUTPUT_VERSION or manifest["run"] != cycle.isoformat()
            or manifest["shape"] != list(SHAPE) or manifest["heightRange"] != [0, HEIGHT]
            or len(prior_bounds) != len(bounds)
            or not all(abs(a - b) < .1 for a, b in zip(prior_bounds, bounds))
            or [frame["lead"] for frame in manifest["frames"]] != list(HOURS)):
        raise ValueError("Prior forecast grid or run changed")
    for frame in manifest["frames"]:
        lead = frame["lead"]
        if frame["valid"] != (cycle + timedelta(hours=lead)).isoformat():
            raise ValueError("Invalid prior forecast record")
        for record, part in ((frame, ""), (frame["wide"], "-wide")):
            digest = record["sha256"]
            if not re.fullmatch(r"[a-f0-9]{64}", digest):
                raise ValueError("Invalid prior forecast checksum")
            name = f"{cycle:%Y%m%d%H}-f{lead:02d}{part}-{digest[:12]}.gz"
            if record["file"] != name:
                raise ValueError("Invalid prior forecast record")
            body = read(url + name, MAX_FRAME)
            if len(body) != record["bytes"] or sha256(body).hexdigest() != digest:
                raise ValueError("Prior forecast frame integrity check failed")
            (OUTPUT / name).write_bytes(body)
    save_manifest(manifest)
    LOG.info("Reused verified HRRR cloud snapshot for %s", cycle)


def collect(reuse_url: str | None) -> None:
    now = datetime.now(timezone.utc)
    cycle = (now - timedelta(hours=2)).replace(minute=0, second=0, microsecond=0)
    cycle -= timedelta(hours=cycle.hour % 3)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    bounds, grid = region_grid()
    wide_bounds, wide_grid = region_grid(WIDE_BOUNDS, WIDE_SAMPLES)
    county = county_mask(grid)
    previous = None
    if reuse_url:
        try:
            previous = json.loads(read(reuse_url + "latest.json", 30_000))
        except (OSError, ValueError) as error:
            LOG.info("Prior HRRR cloud snapshot unavailable: %s", error)
    with ThreadPoolExecutor(max_workers=12) as pool:
        for candidate in (cycle, cycle - timedelta(hours=3)):
            if (reuse_url and isinstance(previous, dict) and previous.get("run") == candidate.isoformat()
                    and previous.get("version") == OUTPUT_VERSION
                    and all(frame.get("wind") and frame.get("sky") and frame.get("wide") for frame in previous.get("frames", ()))):
                try:
                    reuse_snapshot(reuse_url, previous, candidate, bounds)
                    return
                except (OSError, ValueError, KeyError, TypeError) as error:
                    LOG.info("Prior HRRR cloud snapshot did not verify: %s", error)
            try:
                frames = [collect_frame(candidate, hour, grid, pool, county, wide_grid) for hour in HOURS]
                break
            except (OSError, ValueError) as error:
                LOG.info("HRRR run %s unavailable; checking the earlier run: %s", candidate, error)
        else:
            if (reuse_url and isinstance(previous, dict) and previous.get("version") == OUTPUT_VERSION
                    and previous.get("run") in {cycle.isoformat(), (cycle - timedelta(hours=3)).isoformat()}):
                reuse_snapshot(reuse_url, previous, datetime.fromisoformat(previous["run"]), bounds)
                return
            raise ValueError("No complete recent HRRR cloud forecast")
    manifest = {"version": OUTPUT_VERSION, "run": candidate.isoformat(), "shape": SHAPE,
                "channels": CHANNELS, "bands": BANDS, "bounds3857": bounds, "wideBounds3857": wide_bounds,
                "heightRange": [0, HEIGHT],
                "frames": frames}
    save_manifest(manifest)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reuse-published", action="store_true")
    args = parser.parse_args()
    try:
        collect("https://cof-rylopez.github.io/fresno-storm-watch/data/hrrr-clouds/" if args.reuse_published else None)
    except Exception:
        LOG.exception("HRRR forecast clouds unavailable")
        raise SystemExit(1)
