"""Prepare how full of water the ground is for Command, and where forecast rain would fall on ground that is already wet.

NOAA's National Water Model estimates every hour, on a 1 km grid, what share of the pore space in the top 40 cm (16 inches) of
soil holds water. It is a model, not a sensor. Soils differ, so a percentage alone misleads: Fresno's never drops below about
75% even in October. Each cell is therefore also compared with its own past winters (scripts/build-soil-saturation-normal.py).

The flag marks at least 1 inch of Weather Prediction Center forecast rain in 24 hours, within five days, on ground wetter than on
three of four past winter days. The rule comes from replaying winter 2022-23; see docs/soil-saturation.md. Flash flood guidance is
not used: for this area its values are fixed numbers that do not change with the weather.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import hashlib
import io
import json
import logging
import os
from pathlib import Path
import re
from time import sleep
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import warnings

import numpy as np
from PIL import Image
import rasterio
from rasterio.errors import NotGeoreferencedWarning, RasterioError
from rasterio.features import rasterize
from rasterio.io import MemoryFile
from rasterio.transform import Affine
from rasterio.warp import transform, transform_bounds, transform_geom
from rasterio.windows import Window

LOG = logging.getLogger("soil-saturation")
MODEL = "https://storage.googleapis.com/national-water-model"
RAIN = "https://ftp-wpc.ncep.noaa.gov/2p5km_qpf"
NORMAL = Path(__file__).with_name("soil-saturation-normal.png")
SCARS = Path(__file__).resolve().parents[1] / "site/data/burn-scars.json"
COUNTIES = Path(__file__).resolve().parents[1] / "site/data/counties.geojson"
SCHEMA = 1
# The model's own grid: 1 km Lambert cells on a sphere, first row in the south. This window covers Fresno County and neighbours.
GRID_CRS = "+proj=lcc +lat_1=30 +lat_2=60 +lat_0=40 +lon_0=-97 +R=6370000 +units=m +no_defs"
# The model takes ordinary latitudes as if they were on that sphere, so places and outlines must be converted the same way.
PLACE_CRS = "+proj=longlat +R=6370000 +no_defs"
GRID_ROWS, GRID_COLUMNS = 3840, 4608
WEST_EDGE, SOUTH_EDGE, CELL = -2303999.25, -1920000.375, 1000
ROW, COLUMN, ROWS, COLUMNS = 1689, 192, 304, 318
WINDOW_TRANSFORM = Affine(CELL, 0, WEST_EDGE + COLUMN * CELL, 0, CELL, SOUTH_EDGE + ROW * CELL)
BOUNDS = (-120.95, 35.85, -118.3, 37.6)  # west, south, east, north of the pictures; inside the window everywhere
WIDTH = 900
LEVELS = (25, 50, 75, 90)  # percent of past winter days that were drier
WET = LEVELS.index(75)
PAST_DAYS = 14
IMAGE_DAYS = 7
FORECAST_HOURS = (24, 48, 72, 96, 120)
RAIN_HOURS = range(6, 121, 6)
MAX_ANALYSIS_AGE = timedelta(hours=12)
MAX_RUN_AGE = timedelta(hours=24)
MAX_RAIN_AGE = timedelta(hours=24)
MAX_RAIN_BYTES = 4 * 1024 * 1024
MIN_COVERAGE = .97  # lakes, about 2% of this window, have no soil
SIX_HOURS = 6 * 3600
FLAG_INCHES = (1, 2)
PLACES = {"Fresno": (-119.79, 36.75), "Reedley": (-119.45, 36.60), "Mendota": (-120.38, 36.75),
          "Coalinga": (-120.36, 36.14), "Auberry": (-119.49, 37.08), "Shaver Lake": (-119.32, 37.10)}
WETNESS = [("Drier than most winter days", "#c79a5b"), ("Drier half", "#e3cf9f"), ("Wetter half", "#a9d3c4"),
           ("Wettest quarter", "#4a9fc4"), ("Wettest tenth", "#2350a8")]
FLAGS = [("1 to 2 in", "#f59e2e"), ("2 in or more", "#d92f2f")]
IMAGE = re.compile(r"(?:wetness|flag)-\d{10}-[a-f0-9]{16}\.png")
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".nc", GDAL_HTTP_TIMEOUT="40",
                  GDAL_HTTP_MAX_RETRY="2", GDAL_HTTP_RETRY_DELAY="2")
warnings.filterwarnings("ignore", category=NotGeoreferencedWarning)


def land_url(valid: datetime) -> str:
    return f"{MODEL}/nwm.{valid:%Y%m%d}/analysis_assim/nwm.t{valid:%H}z.analysis_assim.land.tm00.conus.nc"


def forecast_url(run: datetime, hours: int) -> str:
    """The run driven by the National Blend of Models, the NWS's own mix of forecasts."""
    return f"{MODEL}/nwm.{run:%Y%m%d}/medium_range_blend/nwm.t{run:%H}z.medium_range_blend.land.f{hours:03d}.conus.nc"


def exists(url: str) -> bool:
    try:
        with urlopen(Request(url, method="HEAD"), timeout=20) as response:
            return response.status == 200
    except OSError:
        return False


def read_window(url: str) -> np.ndarray:
    """This window only, about 2 MB of a 140 MB file. First row is the south; NaN where the model has no soil."""
    for attempt in range(3):
        try:
            with rasterio.open(f'HDF5:"/vsicurl/{url}"://SOILSAT_TOP') as source:
                if source.shape != (GRID_ROWS, GRID_COLUMNS):
                    raise ValueError("National Water Model grid changed")
                raw = source.read(1, window=Window(COLUMN, ROW, COLUMNS, ROWS))
                scale = source.scales[0]
            values = raw.astype(np.float32) * np.float32(scale)
            values[raw < 0] = np.nan
            return values
        except RasterioError:
            if attempt == 2:
                raise
            sleep(2)


def percent_full(url: str) -> np.ndarray:
    values = read_window(url)
    known = np.isfinite(values)
    if known.mean() < MIN_COVERAGE or values[known].max() > 1.001:
        raise ValueError(f"Unusable soil saturation in {url}")
    return values * 100


def load_normal() -> np.ndarray:
    """(level, row, column): percent full that 25, 50, 75 and 90% of past winter days stayed under."""
    grid = np.moveaxis(np.asarray(Image.open(NORMAL)), -1, 0).astype(np.float32)
    if grid.shape != (len(LEVELS), ROWS, COLUMNS):
        raise ValueError("Winter comparison does not match the window")
    grid[grid == 255] = np.nan
    return grid


def rank(full: np.ndarray, normal: np.ndarray) -> np.ndarray:
    """0 (drier than most winter days) to 4 (wettest tenth); -1 where either is missing."""
    with np.errstate(invalid="ignore"):
        result = (full[None] >= normal).sum(axis=0)
    return np.where(np.isfinite(full) & np.isfinite(normal).all(axis=0), result, -1).astype(np.int8)


def find_analysis(now: datetime) -> datetime:
    hour = now.replace(minute=0, second=0, microsecond=0)
    for back in range(int(MAX_ANALYSIS_AGE.total_seconds() // 3600) + 1):
        if exists(land_url(hour - timedelta(hours=back))):
            return hour - timedelta(hours=back)
    raise ValueError("No recent National Water Model analysis")


def find_run(now: datetime) -> datetime | None:
    """The newest run whose last file we need is posted; files appear in order over a few hours."""
    hour = now.replace(hour=now.hour // 6 * 6, minute=0, second=0, microsecond=0)
    for back in range(0, int(MAX_RUN_AGE.total_seconds() // 3600) + 1, 6):
        if exists(forecast_url(hour - timedelta(hours=back), FORECAST_HOURS[-1])):
            return hour - timedelta(hours=back)
    return None


def rain_period(tags: dict[str, str], run: datetime, hours: int) -> int:
    """End time of one file's rainfall total, after checking it is what the name says: one accumulation (1) over 6 hours (unit 1)."""
    end = int((run + timedelta(hours=hours)).timestamp())
    fields = tags.get("GRIB_PDS_TEMPLATE_ASSEMBLED_VALUES", "").split()
    if (tags.get("GRIB_UNIT"), tags.get("GRIB_PDS_PDTN"), tags.get("GRIB_VALID_TIME")) != ("[kg/(m^2)]", "8", str(end)) \
            or len(fields) != 29 or [fields[i] for i in (21, 23, 25, 26)] != ["1", "1", "1", "6"]:
        raise ValueError("WPC rainfall file contract changed")
    return end


def day_windows(ends: list[int], now: int) -> list[tuple[int, ...]]:
    """Positions of every four back-to-back periods (24 hours) that are not over yet."""
    return [tuple(range(i, i + 4)) for i in range(len(ends) - 3)
            if ends[i + 3] - ends[i] == 3 * SIX_HOURS and all(ends[j + 1] - ends[j] == SIX_HOURS for j in range(i, i + 3)) and ends[i + 3] > now]


def read_rain(run: datetime, hours: int) -> tuple[int, np.ndarray]:
    """(period end, inches on the soil grid) for one six-hour period."""
    url = f"{RAIN}/p06m_{run:%Y%m%d%H}f{hours:03d}.grb"
    with urlopen(Request(url, headers={"User-Agent": "Fresno-Storm-Watch/1.0"}), timeout=40) as response:
        payload = response.read(MAX_RAIN_BYTES + 1)
    if len(payload) > MAX_RAIN_BYTES or b"GRIB" not in payload[:4096]:
        raise ValueError("Invalid WPC rainfall payload")
    with MemoryFile(payload) as memory, memory.open() as source:
        end = rain_period(source.tags(1), run, hours)
        longitude, latitude = cell_centers()
        x, y = transform("EPSG:4326", source.crs, longitude.ravel(), latitude.ravel())
        columns, rows = (np.floor(v).astype(int) for v in apply(~source.transform, x, y))
        values = source.read(1, masked=True).astype(np.float32).filled(np.nan)
        return end, values[rows, columns].reshape(ROWS, COLUMNS) / 25.4


def load_rain(now: datetime) -> tuple[list[int], int, np.ndarray]:
    """(period ends, issue time, inches per period) from the newest complete Weather Prediction Center forecast."""
    newest = now.replace(hour=now.hour // 6 * 6, minute=0, second=0, microsecond=0)
    for back in range(0, int(MAX_RAIN_AGE.total_seconds() // 3600), 6):
        run = newest - timedelta(hours=back)
        try:
            with ThreadPoolExecutor(4) as pool:
                periods = list(pool.map(lambda hours: read_rain(run, hours), RAIN_HOURS))
        except HTTPError as error:
            if error.code != 404:
                raise
            continue  # still being posted, and later periods can be posted before earlier ones
        return [end for end, _ in periods], int(run.timestamp()), np.stack([inches for _, inches in periods])
    raise ValueError("No complete WPC rainfall forecast in the last day")


def apply(matrix: Affine, x, y) -> tuple[np.ndarray, np.ndarray]:
    x, y = np.asarray(x), np.asarray(y)
    return matrix.a * x + matrix.b * y + matrix.c, matrix.d * x + matrix.e * y + matrix.f


def cell_centers() -> tuple[np.ndarray, np.ndarray]:
    columns, rows = np.meshgrid(np.arange(COLUMNS) + .5, np.arange(ROWS) + .5)
    x, y = apply(WINDOW_TRANSFORM, columns, rows)
    longitude, latitude = transform(GRID_CRS, PLACE_CRS, x.ravel(), y.ravel())
    return np.reshape(longitude, x.shape), np.reshape(latitude, x.shape)


def flag_rain(ends: list[int], inches: np.ndarray, states: list[tuple[int, np.ndarray]], now: int,
              county: np.ndarray) -> tuple[np.ndarray, np.ndarray, int, int, int | None]:
    """(level per cell, most rain in a day per cell, start, end, start of the first day that flags 1% of the county).

    Each 24-hour total is held against the ground just before it.

    states are (time, rank grid) in time order, the current estimate first. Level 0 is no flag; -1 is not judged.
    """
    windows = day_windows(ends, now)
    if not windows:
        raise ValueError("NWS rainfall forecast has no complete day ahead")
    level = np.zeros((ROWS, COLUMNS), np.int8)
    most = np.zeros((ROWS, COLUMNS), np.float32)
    judged = np.ones((ROWS, COLUMNS), bool)
    first = None
    for window in windows:
        start = ends[window[0]] - SIX_HOURS
        ground = [grid for time, grid in states if time <= max(start, states[0][0])][-1]
        total = inches[list(window)].sum(axis=0)
        judged &= np.isfinite(total) & (ground >= 0)
        with np.errstate(invalid="ignore"):
            amount = sum((total >= limit).astype(np.int8) for limit in FLAG_INCHES)
        today = np.where(ground > WET, amount, 0)
        if first is None and (today[county] > 0).mean() >= .01:
            first = start
        level = np.maximum(level, today)
        most = np.fmax(most, total)
    return np.where(judged, level, -1).astype(np.int8), np.where(judged, most, np.nan), ends[windows[0][0]] - SIX_HOURS, ends[windows[-1][-1]], first


def scar_days(ends: list[int], inches: np.ndarray, states: list[tuple[int, np.ndarray]], now: int, points: np.ndarray) -> list[dict]:
    """For one burn scar: each day's share of drainages with an inch or more of rain on wet ground, and the median rain.

    A day runs 12 to 12 UTC (4 AM to 4 AM in winter), the day of the NWS outlooks. The first entry is the next 24 hours of the forecast.
    points are (longitude, latitude). A day with rain or ground missing at any drainage is left out, never called dry.
    """
    row, column = grid_index(points[:, 0], points[:, 1])
    windows, result = day_windows(ends, now), []
    for window in windows[:1] + [w for w in windows[1:] if (ends[w[0]] - SIX_HOURS) % 86400 == 12 * 3600]:
        start = ends[window[0]] - SIX_HOURS
        ground = [grid for time, grid in states if time <= max(start, states[0][0])][-1][row, column]
        rain = inches[list(window)].sum(axis=0)[row, column]
        if np.isfinite(rain).all() and (ground >= 0).all():
            result.append({"start": stamp(start), "end": stamp(ends[window[-1]]), "rain": round(float(np.median(rain)), 1),
                           "share": round(float(((rain >= FLAG_INCHES[0]) & (ground > WET)).mean()), 2)})
    return result


def picture(classes: np.ndarray, colors: list[str]) -> Image.Image:
    """Nearest-cell warp to the Web Mercator extent both maps draw; negative classes stay clear."""
    extent = transform_bounds("EPSG:4326", "EPSG:3857", *BOUNDS)
    height = round(WIDTH * (extent[3] - extent[1]) / (extent[2] - extent[0]))
    # Sample by position: the model's sphere cannot be handed to a datum-aware warp without shifting it.
    x = extent[0] + (np.arange(WIDTH) + .5) * (extent[2] - extent[0]) / WIDTH
    y = extent[3] - (np.arange(height) + .5) * (extent[3] - extent[1]) / height
    longitude = np.degrees(x / 6378137)
    latitude = np.degrees(np.arctan(np.sinh(y / 6378137)))
    grid_longitude, grid_latitude = np.meshgrid(longitude, latitude)
    row, column = grid_index(grid_longitude, grid_latitude)
    values = classes[row, column]
    rgba = np.zeros((*values.shape, 4), np.uint8)
    for index, color in enumerate(colors):
        rgba[values == index] = (*bytes.fromhex(color[1:]), 255)
    return Image.fromarray(rgba)


def grid_index(longitude, latitude) -> tuple[np.ndarray, np.ndarray]:
    longitude, latitude = np.asarray(longitude, float), np.asarray(latitude, float)
    x, y = transform(PLACE_CRS, GRID_CRS, longitude.ravel(), latitude.ravel())
    column, row = apply(~WINDOW_TRANSFORM, x, y)
    row, column = np.floor(row).astype(int).reshape(longitude.shape), np.floor(column).astype(int).reshape(longitude.shape)
    if row.min() < 0 or column.min() < 0 or row.max() >= ROWS or column.max() >= COLUMNS:
        raise ValueError("Place is outside the soil window")
    return row, column


def county_mask() -> np.ndarray:
    features = json.loads(COUNTIES.read_text(encoding="utf-8"))["features"]
    geometry = next(f["geometry"] for f in features if f["properties"]["GEOID"] == "06019")
    return rasterize([transform_geom(PLACE_CRS, GRID_CRS, geometry)], (ROWS, COLUMNS), transform=WINDOW_TRANSFORM).astype(bool)


def around(grid: np.ndarray, place: tuple[float, float]) -> np.ndarray:
    row, column = (int(v) for v in grid_index(*place))
    return grid[row - 2:row + 3, column - 2:column + 3]


def share(mask: np.ndarray, county: np.ndarray, known: np.ndarray) -> float:
    return round(100 * float((mask & county).sum()) / max(1, int((known & county).sum())), 1)


def stamp(moment: datetime | int) -> str:
    moment = datetime.fromtimestamp(moment, timezone.utc) if isinstance(moment, int) else moment
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def write(path: Path, payload: bytes) -> None:
    temp = path.with_suffix(".tmp")
    temp.write_bytes(payload)
    os.replace(temp, path)


def save(image: Image.Image, output: Path, kind: str, moment: datetime) -> str:
    stream = io.BytesIO()
    image.quantize(16).save(stream, format="PNG", optimize=True)
    name = f"{kind}-{moment:%Y%m%d%H}-{hashlib.sha256(stream.getvalue()).hexdigest()[:16]}.png"
    write(output / name, stream.getvalue())
    return name


def collect(output: Path, now: datetime) -> None:
    output.mkdir(parents=True, exist_ok=True)
    normal, county = load_normal(), county_mask()
    latest, run = find_analysis(now), find_run(now)
    wanted = [(latest - timedelta(days=back), land_url(latest - timedelta(days=back)), False) for back in range(PAST_DAYS, -1, -1)]
    if run:
        wanted += [(run + timedelta(hours=h), forecast_url(run, h), True) for h in FORECAST_HOURS if run + timedelta(hours=h) > latest]

    def attempt(entry: tuple[datetime, str, bool]) -> np.ndarray | None:
        try:
            return percent_full(entry[1])
        except (RasterioError, ValueError) as error:
            LOG.warning("Soil saturation %s unavailable: %s", entry[0], error)
            return None

    with ThreadPoolExecutor(6) as pool:
        grids = list(pool.map(attempt, wanted))
        rain = pool.submit(load_rain, now)
    current = grids[PAST_DAYS]
    if current is None:
        raise ValueError("The current soil estimate could not be read")
    states, days = [], []
    series: dict[str, list[dict]] = {name: [] for name in PLACES}
    for (moment, _, forecast), full in zip(wanted, grids):
        if full is None:
            continue
        ranks = rank(full, normal)
        for name, place in PLACES.items():
            series[name].append({"time": stamp(moment), "full": round(float(np.nanmedian(around(full, place)))), "forecast": forecast})
        if moment >= latest:
            states.append((int(moment.timestamp()), ranks))
        if moment >= latest - timedelta(days=IMAGE_DAYS):
            days.append({"valid": stamp(moment), "forecast": forecast, "file": save(picture(ranks, [c for _, c in WETNESS]), output, "wetness", moment),
                         "wetPercent": share(ranks > WET, county, ranks >= 0)})
    ranks = states[0][1]
    scars = []
    places = [{"name": name, "coordinates": place, "rank": int(np.median(around(ranks, place))), "series": series[name]}
              for name, place in PLACES.items()]
    flag = None
    try:
        ends, issued, inches = rain.result()
        level, most, start, end, first = flag_rain(ends, inches, states, int(now.timestamp()), county)
        flag = {"file": save(picture(np.where(level > 0, level - 1, -1), [c for _, c in FLAGS]), output, "flag", now), "start": stamp(start), "end": stamp(end),
                "issued": stamp(issued), "first": stamp(first) if first is not None else None, "countyPercent": share(level > 0, county, level >= 0), "heavyPercent": share(level > 1, county, level >= 0),
                "mostRain": round(float(np.nanmax(np.where(county, most, np.nan))), 1)}
        for entry, place in zip(places, PLACES.values()):
            entry["flag"], entry["rain"] = int(np.median(around(level, place))), round(float(np.nanmedian(around(most, place))), 1)
        for scar in json.loads(SCARS.read_text(encoding="utf-8"))["scars"]:
            points = np.array([d["point"] for d in scar["drainages"]])
            scars.append({"id": scar["id"], "issued": stamp(issued), "days": scar_days(ends, inches, states, int(now.timestamp()), points)})
    except (OSError, ValueError, KeyError, RasterioError) as error:
        LOG.warning("Rain on wet ground not judged: %s", error)
    legend = lambda rows: [{"label": label, "color": color} for label, color in rows]
    manifest = {"schemaVersion": SCHEMA, "source": "https://water.noaa.gov/about/nwm", "bounds": BOUNDS, "generatedAt": stamp(now), "valid": stamp(latest),
                "forecastRun": stamp(run) if run else None, "days": days, "places": places, "flag": flag, "burnScars": scars,
                "legend": {"wetness": legend(WETNESS), "flag": legend(FLAGS)}}
    write(output / "latest.json", json.dumps(manifest, ensure_ascii=False).encode())
    retained = {entry["file"] for entry in days} | ({flag["file"]} if flag else set())
    for old in output.glob("*.png"):
        if IMAGE.fullmatch(old.name) and old.name not in retained:
            old.unlink()
    LOG.info("Soil saturation at %s: %.0f%% of Fresno County in its wettest quarter; flag %s; %s", manifest["valid"],
             next(d["wetPercent"] for d in days if d["valid"] == manifest["valid"]), flag,
             {p["name"]: (next((s["full"] for s in p["series"] if s["time"] == manifest["valid"]), None), p["rank"]) for p in places})


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("site/data/soil-saturation"))
    options = parser.parse_args()
    collect(options.output, datetime.now(timezone.utc))
