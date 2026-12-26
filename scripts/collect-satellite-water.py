"""Prepare satellite-observed water outside its usual places for Command, from Copernicus Global Flood Monitoring (GFM).

GFM maps water in every Sentinel-1 radar image, normally within hours. Radar sees through cloud, but dry smooth fields also
look like water: in September and October 2026 GFM called up to 15,800 acres of Fresno County flooded on a pass, and in the
two passes checked against clear optical images only 1 to 2% of it was water. So a place is drawn only when an evening pass and the next morning's
pass, which look from opposite sides, both call it flooded, in a patch of at least MIN_ACRES. Places already called flooded
weeks earlier are kept as a separate, weaker class. See docs/satellite-water.md for the checks behind these rules.
"""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta, timezone
import json
import logging
import os
from pathlib import Path
from time import sleep
from urllib.request import Request, urlopen

import numpy as np
import rasterio
from rasterio.errors import RasterioError
from rasterio.features import bounds as geometry_bounds, rasterize, shapes, sieve
from rasterio.transform import from_origin
from rasterio.warp import transform_geom
from rasterio.windows import from_bounds

LOG = logging.getLogger("satellite-water")
SEARCH = "https://stac.eodc.eu/api/v1/search"
SOURCE = "https://global-flood.emergency.copernicus.eu/"
PUBLISHED = "https://cof-rylopez.github.io/fresno-storm-watch/data/satellite-water/latest.json"
COUNTIES = Path(__file__).resolve().parents[1] / "site/data/counties.geojson"
SCHEMA = 1
AREA = (-120.95, 35.78, -118.75, 37.2)  # west, south, east, north: the valley side of the three counties
NAMES = {"06019": "Fresno", "06031": "Kings", "06107": "Tulare"}
# The two Sentinel-1 tracks that each cover nearly all of the valley floor pass within a minute of the same UTC time on every
# visit (A137 at 01:58, D144 at 13:59). Neighbouring tracks are 8 minutes away. Older GFM files do not name their track.
TRACKS = {"evening": (time(1, 55), time(2, 2)), "morning": (time(13, 55), time(14, 3))}
PAIR_HOURS = 24
BASELINE_DAYS = (12, 40)  # earlier passes, counted back from the evening pass
MIN_COVERAGE = .9
CELL = 40  # metres; GFM is 20 m
MIN_ACRES = 10
ACRE = 4046.856
# GFM's Equi7 grid is equidistant from (52 N, 97.5 W); at Fresno it overstates area by about 3%.
AREA_SCALE = 1.03
CELL_ACRES = CELL * CELL / ACRE / AREA_SCALE
FLOOD, EXCLUDED = "ensemble_flood_extent", "exclusion_mask"
ALLOWED = "https://data.eodc.eu/"
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
                  GDAL_HTTP_TIMEOUT="40", GDAL_HTTP_MAX_RETRY="2", GDAL_HTTP_RETRY_DELAY="2")


def read_json(url: str, body: dict | None = None) -> dict:
    data = None if body is None else json.dumps(body).encode()
    headers = {"User-Agent": "Fresno-Storm-Watch/1.0", "Content-Type": "application/json"}
    with urlopen(Request(url, data, headers), timeout=60) as response:
        return json.load(response)


def search(start: datetime, end: datetime) -> list[dict]:
    stamp = "%Y-%m-%dT%H:%M:%SZ"
    page = {"collections": ["GFM"], "bbox": list(AREA), "limit": 200, "datetime": f"{start:{stamp}}/{end:{stamp}}"}
    found: list[dict] = []
    for _ in range(20):
        result = read_json(SEARCH, page)
        found += result["features"]
        following = next((link for link in result.get("links", []) if link["rel"] == "next"), None)
        if not following or not result["features"]:
            return found
        page = following["body"]
    raise ValueError("GFM search did not end")


def item_time(item: dict) -> datetime:
    return datetime.fromisoformat(item["properties"]["datetime"])


def track(item: dict) -> str | None:
    clock = item_time(item).time()
    return next((name for name, (start, end) in TRACKS.items() if start <= clock < end), None)


def group_passes(items: list[dict]) -> list[dict]:
    """One entry per satellite pass on the two valley tracks, oldest first."""
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for item in items:
        if track(item):
            groups[track(item), item_time(item).date()].append(item)
    return sorted(({"track": key[0], "time": min(map(item_time, group)), "items": group} for key, group in groups.items()),
                  key=lambda entry: entry["time"])


def find_pairs(passes: list[dict]) -> list[tuple[dict, dict]]:
    """Each morning pass with the evening pass just before it. Either can be missing, and then there is no pair."""
    pairs = []
    for before, after in zip(passes, passes[1:]):
        if (before["track"], after["track"]) == ("evening", "morning") and after["time"] - before["time"] <= timedelta(hours=PAIR_HOURS):
            pairs.append((before, after))
    return pairs


class Grid:
    """The three counties' valley side on GFM's own grid, so no pixel is resampled across projections."""

    def __init__(self, wkt: str):
        self.crs = wkt
        west, south, east, north = AREA
        box = {"type": "Polygon", "coordinates": [[[west, south], [east, south], [east, north], [west, north], [west, south]]]}
        left, bottom, right, top = geometry_bounds(transform_geom("EPSG:4326", wkt, box))
        snap = lambda value: round(value / CELL) * CELL
        self.left, self.bottom, self.right, self.top = snap(left), snap(bottom), snap(right), snap(top)
        self.shape = ((self.top - self.bottom) // CELL, (self.right - self.left) // CELL)
        self.transform = from_origin(self.left, self.top, CELL, CELL)
        inside = self.mask(box)
        features = json.loads(COUNTIES.read_text(encoding="utf-8"))["features"]
        self.counties = {NAMES[f["properties"]["GEOID"]]: self.mask(f["geometry"]) & inside
                         for f in features if f["properties"]["GEOID"] in NAMES}
        if len(self.counties) != len(NAMES):
            raise ValueError("County outlines are incomplete")
        self.area = np.logical_or.reduce(list(self.counties.values()))

    def mask(self, geometry: dict) -> np.ndarray:
        shape = transform_geom("EPSG:4326", self.crs, geometry)
        return rasterize([shape], self.shape, transform=self.transform).astype(bool)

    def read(self, item: dict, layer: str) -> np.ndarray:
        """One GFM tile placed on this grid; 255 where the tile or the image has nothing."""
        grid = np.full(self.shape, 255, np.uint8)
        href = item["assets"][layer]["href"]
        if not href.startswith(ALLOWED):
            raise ValueError("GFM file is on an unexpected host")
        for attempt in range(3):
            try:
                with rasterio.open(f"/vsicurl/{href}") as source:
                    edge = source.bounds
                    left, bottom = max(self.left, edge.left), max(self.bottom, edge.bottom)
                    right, top = min(self.right, edge.right), min(self.top, edge.top)
                    if left >= right or bottom >= top:
                        return grid
                    rows, columns = round((top - bottom) / CELL), round((right - left) / CELL)
                    row, column = round((self.top - top) / CELL), round((left - self.left) / CELL)
                    window = from_bounds(left, bottom, right, top, source.transform)
                    grid[row:row + rows, column:column + columns] = source.read(1, window=window, out_shape=(rows, columns))
                    return grid
            except RasterioError:
                if attempt == 2:
                    raise
                sleep(2)

    def mosaic(self, entry: dict, layer: str) -> np.ndarray:
        result = np.full(self.shape, 255, np.uint8)
        for item in entry["items"]:
            if layer in item["assets"]:
                part = self.read(item, layer)
                result = np.where(result == 255, part, result)
        return result

    def acres(self, mask: np.ndarray) -> dict[str, int]:
        return {name: round(float((mask & county).sum()) * CELL_ACRES) for name, county in self.counties.items()}

    def polygons(self, mask: np.ndarray, kind: str) -> list[dict]:
        features = []
        for geometry, _ in shapes(mask.astype(np.uint8), mask, 4, self.transform):
            geometry = transform_geom(self.crs, "EPSG:4326", geometry, precision=4)
            features.append({"type": "Feature", "geometry": geometry, "properties": {"kind": kind}})
        return features


def classify(evening: np.ndarray, morning: np.ndarray, earlier: list[np.ndarray], area: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(new, before): flooded on both passes, split by whether any earlier pass already said so. Small patches and holes go."""
    both = (evening == 1) & (morning == 1) & area
    seen = np.logical_or.reduce([layer == 1 for layer in earlier]) if earlier else np.zeros_like(both)
    cells = round(MIN_ACRES / CELL_ACRES)
    keep = lambda mask: sieve(mask.astype(np.uint8), cells, connectivity=8).astype(bool) & area
    new = keep(both & ~seen)
    return new, keep(both & seen) & ~new


def build(grid: Grid, pair: tuple[dict, dict], earlier: list[dict]) -> dict:
    with ThreadPoolExecutor(8) as pool:
        layers = list(pool.map(lambda entry: grid.mosaic(entry, FLOOD), [*pair, *earlier]))
        excluded = grid.mosaic(pair[1], EXCLUDED) if EXCLUDED in pair[1]["items"][0]["assets"] else None
    evening, morning = layers[:2]
    for entry, layer in zip(pair, layers):
        coverage = float((layer[grid.area] != 255).mean())
        if coverage < MIN_COVERAGE:
            raise ValueError(f"Pass {entry['time']:%Y-%m-%d %H:%M} covers only {coverage:.0%} of the valley")
    new, before = classify(evening, morning, layers[2:], grid.area)
    single = [float(((layer == 1) & grid.area).sum()) * CELL_ACRES for layer in (evening, morning)]
    iso = lambda entry: entry["time"].astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    return {
        "schemaVersion": SCHEMA, "source": SOURCE, "passes": [iso(entry) for entry in pair],
        "comparedWith": [iso(entry) for entry in earlier], "minAcres": MIN_ACRES,
        "acres": {"new": grid.acres(new), "before": grid.acres(before)},
        "passAcres": [round(value) for value in single],
        "notJudgedPercent": None if excluded is None else round(100 * float((excluded[grid.area] == 1).mean())),
        "type": "FeatureCollection", "features": grid.polygons(before, "before") + grid.polygons(new, "new"),
    }


def baseline_for(pair: tuple[dict, dict], passes: list[dict]) -> list[dict]:
    newest, oldest = (pair[0]["time"] - timedelta(days=days) for days in BASELINE_DAYS)
    return [entry for entry in passes if oldest <= entry["time"] <= newest]


def grid_for(items: list[dict]) -> Grid:
    return Grid(items[0]["properties"]["proj:wkt2"])


def write(path: Path, document: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(document, separators=(",", ":")), encoding="utf-8")
    os.replace(temp, path)


def published() -> dict | None:
    try:
        document = read_json(PUBLISHED)
        return document if document.get("schemaVersion") == SCHEMA else None
    except (OSError, ValueError) as error:
        LOG.info("No published satellite water to reuse: %s", error)
        return None


def collect(output: Path, reuse: bool, now: datetime) -> None:
    items = search(now - timedelta(days=BASELINE_DAYS[1] + 14), now)
    passes = group_passes(items)
    pairs = find_pairs(passes)
    if not pairs:
        raise ValueError("No evening and morning pass pair in the last weeks")
    pair = pairs[-1]
    old = published() if reuse else None
    wanted = [entry["time"].astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z") for entry in pair]
    document = old if old and old.get("passes") == wanted else build(grid_for(items), pair, baseline_for(pair, passes))
    document["generatedAt"] = now.isoformat(timespec="seconds")
    write(output / "latest.json", document)
    LOG.info("Satellite water: passes %s, acres %s, single-pass acres %s", document["passes"], document["acres"], document["passAcres"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("site/data/satellite-water"))
    parser.add_argument("--reuse-published", action="store_true")
    parser.add_argument("--now", type=datetime.fromisoformat, help="Prepare what was available at this UTC time (for checks)")
    options = parser.parse_args()
    collect(options.output, options.reuse_published, (options.now or datetime.now(timezone.utc)).astimezone(timezone.utc))
