"""Compare forecast rain with the USGS mudslide limits of every rated drainage in the county's recent burn scars.

Rain is NOAA's HRRR model, hour by hour: the newest finished run for the next 18 hours, then the newest 48-hour run. Hourly snow
(as water) is taken off, because falling snow does not run off like rain. USGS limits assume a fresh burn and ignore snowmelt, so
rain falling on snow is counted separately. Only three short messages of each large file are downloaded. See docs/burn-scars.md.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import logging
import os
from pathlib import Path
from time import sleep
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import numpy as np
from rasterio.io import MemoryFile
from rasterio.warp import transform

LOG = logging.getLogger("burn-scars")
MODEL = "https://noaa-hrrr-bdp-pds.s3.amazonaws.com"
PUBLISHED = "https://cof-rylopez.github.io/fresno-storm-watch/data/burn-scars-latest.json"
REFERENCE = Path(__file__).resolve().parents[1] / "site/data/burn-scars.json"
SCHEMA = 1
RADAR = REFERENCE.parent / "mrms"  # written earlier in the same site update
MAX_RADAR_AGE = timedelta(hours=6)
WET_GROUND = REFERENCE.parent / "soil-saturation/latest.json"  # also from the same site update
MAX_WET_AGE = timedelta(hours=24)
SHORT, LONG = 18, 48  # hours ahead: every run, and the runs at 00, 06, 12 and 18 UTC
MAX_SHORT_AGE, MAX_LONG_AGE = 4, 13
MM = 25.4
SNOW_ON_GROUND = 1 / 39.37  # one inch, in metres
MAX_MESSAGE = 4 * 1024 * 1024


def file_url(run: datetime, hour: int) -> str:
    return f"{MODEL}/hrrr.{run:%Y%m%d}/conus/hrrr.t{run:%H}z.wrfsfcf{hour:02d}.grib2"


def fetch(url: str, span: tuple[int, int] | None = None) -> bytes:
    headers = {"User-Agent": "Fresno-Storm-Watch/1.0"} | ({"Range": f"bytes={span[0]}-{span[1]}"} if span else {})
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers=headers), timeout=30) as response:
                if span and response.status != 206:
                    raise ValueError("NOAA ignored the byte range")
                return response.read(MAX_MESSAGE + 1)
        except HTTPError:
            raise
        except OSError:
            if attempt == 2:
                raise
            sleep(1)


def spans(index: str, hour: int) -> dict[str, tuple[int, int]]:
    """Byte range of the hour's precipitation, its snow (as water), and the snow depth."""
    wanted = {f":APCP:surface:{hour - 1}-{hour} hour acc fcst:": "all", f":WEASD:surface:{hour - 1}-{hour} hour acc fcst:": "snow",
              f":SNOD:surface:{hour} hour fcst:": "depth"}
    lines = [line for line in index.splitlines() if line]
    result = {}
    for line, following in zip(lines, lines[1:]):
        for text, name in wanted.items():
            if text in line:
                result[name] = int(line.split(":")[1]), int(following.split(":")[1]) - 1
    if len(result) != 3 or any(not 0 < end - start < MAX_MESSAGE for start, end in result.values()):
        raise ValueError("HRRR file contents changed")
    return result


def sample(payload: bytes, points: np.ndarray) -> np.ndarray:
    """Value of the 3 km model cell that holds each point."""
    with MemoryFile(payload) as memory, memory.open() as source:
        x, y = transform("EPSG:4326", source.crs, points[:, 0], points[:, 1])
        columns, rows = ~source.transform * (np.asarray(x), np.asarray(y))
        rows, columns = np.floor(rows).astype(int), np.floor(columns).astype(int)
        if rows.min() < 0 or columns.min() < 0 or rows.max() >= source.height or columns.max() >= source.width:
            raise ValueError("A burn scar is outside the HRRR grid")
        values = source.read(1, masked=True).astype(np.float64).filled(np.nan)[rows, columns]
    if not np.isfinite(values).all() or values.min() < 0:
        raise ValueError("HRRR values are missing over a burn scar")
    return values


def read_hour(run: datetime, hour: int, points: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(inches of rain in the hour ending then, inches of that which fell where snow lay on the ground) per point."""
    url = file_url(run, hour)
    parts = {name: sample(fetch(url, span), points) for name, span in spans(fetch(url + ".idx").decode(), hour).items()}
    if parts["all"].max() > 200:
        raise ValueError("Implausible HRRR rain")
    rain = np.maximum(parts["all"] - parts["snow"], 0) / MM
    return rain, np.where(parts["depth"] >= SNOW_ON_GROUND, rain, 0)


def posted(run: datetime, hour: int) -> bool:
    try:
        fetch(file_url(run, hour) + ".idx")
        return True
    except HTTPError as error:
        if error.code in (403, 404):
            return False
        raise


def newest(now: datetime, last: int, step: int, age: int) -> datetime | None:
    """Newest run with every hour out. The last hour alone is no proof: hour 16 has come out eight minutes after hour 18."""
    start = now.replace(hour=now.hour // step * step, minute=0, second=0, microsecond=0)
    with ThreadPoolExecutor(12) as pool:
        for back in range(0, age + 1, step):
            run = start - timedelta(hours=back)
            if posted(run, last) and all(pool.map(lambda hour: posted(run, hour), range(1, last))):
                return run
    return None


def plan(now: datetime, short: datetime | None, long: datetime | None) -> list[tuple[datetime, datetime, int]]:
    """(end of hour, run, hours ahead) for every hour not over yet, from the newest run that has it, without gaps."""
    chosen: dict[datetime, tuple[datetime, int]] = {}
    for run, last in sorted(((r, n) for r, n in ((long, LONG), (short, SHORT)) if r), key=lambda pair: pair[0]):
        for hour in range(1, last + 1):
            chosen[run + timedelta(hours=hour)] = run, hour
    ends = sorted(end for end in chosen if end > now)
    if not ends or ends[0] - now > timedelta(hours=1) or any(b - a != timedelta(hours=1) for a, b in zip(ends, ends[1:])):
        raise ValueError("No unbroken HRRR forecast from now")
    return [(end, *chosen[end]) for end in ends]


def stamp(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def judge(limits: np.ndarray, rain: np.ndarray, on_snow: np.ndarray, ends: list[datetime]) -> dict:
    """One scar. rain and on_snow are (hour, drainage) inches."""
    over = rain >= limits
    count = over.sum(axis=1)
    reached = over.any(axis=0)
    # The hour to name: when most drainages are at their limit, else when rain is heaviest across the scar.
    worst = int(count.argmax() if count.any() else rain.mean(axis=1).argmax())
    during = np.flatnonzero(count)
    return {"reached": np.flatnonzero(reached).tolist(), "peakHour": round(float(rain.max()), 2), "worstHourEnd": stamp(ends[worst]),
            "firstHourEnd": stamp(ends[during[0]]) if during.size else None, "lastHourEnd": stamp(ends[during[-1]]) if during.size else None,
            "typicalLimit": round(float(np.median(limits)), 2), "lowestLimit": round(float(limits.min()), 2),
            "rainTotal": round(float(np.median(rain.sum(axis=0))), 1),
            "rainOnSnow": {"share": round(float((on_snow.sum(axis=0) >= .5).mean()), 2), "most": round(float(on_snow.sum(axis=0).max()), 1)},
            "hourly": [round(float(v), 2) for v in rain.max(axis=1)], "over": count.tolist()}


def add_radar(document: dict, scars: list[dict], now: datetime, folder: Path = RADAR) -> dict:
    """Rain already measured in the last day, from the collected MRMS grid. Left out, not guessed, when it is missing or old."""
    for entry in document["scars"]:
        entry["radar"] = None
    try:
        grid = json.loads((folder / "latest.json").read_text())["grid"]
        total = json.loads((folder / "total-24h.json").read_text())
        valid = datetime.fromisoformat(total["valid"])
        if not timedelta(0) <= now - valid <= MAX_RADAR_AGE or len(total["rain"]) != grid["width"] * grid["height"]:
            raise ValueError("Radar rain is old or does not match its grid")
        rain = np.array(total["rain"], float).reshape(grid["height"], grid["width"])
        for entry, scar in zip(document["scars"], scars):
            points = np.array([d["point"] for d in scar["drainages"]])
            columns = np.rint((points[:, 0] - grid["x0"]) / grid["dx"]).astype(int)
            rows = np.rint((points[:, 1] - grid["y0"]) / grid["dy"]).astype(int)
            if min(rows.min(), columns.min()) < 0 or rows.max() >= grid["height"] or columns.max() >= grid["width"]:
                raise ValueError("A burn scar is outside the radar grid")
            values = rain[rows, columns]
            if np.isfinite(values).all():
                entry["radar"] = {"valid": total["valid"], "hours": total["hours"], "typical": round(float(np.median(values)), 1), "most": round(float(values.max()), 1)}
    except (OSError, ValueError, KeyError, TypeError) as error:
        LOG.warning("Radar rain over the burn scars not added: %s", error)
    return document


def add_wet_ground(document: dict, now: datetime, path: Path = WET_GROUND) -> dict:
    """Days with heavy rain on soaked ground, from the collected ground saturation. None, never an empty list, when it is missing or old."""
    for entry in document["scars"]:
        entry["wetGround"] = None
    try:
        found = {scar["id"]: scar for scar in json.loads(path.read_text())["burnScars"]}
        for entry in document["scars"]:
            scar = found[entry["id"]]
            if not timedelta(0) <= now - datetime.fromisoformat(scar["issued"]) <= MAX_WET_AGE or not scar["days"]:
                raise ValueError("Rain on wet ground is old or empty")
            entry["wetGround"] = {"issued": scar["issued"], "days": scar["days"]}
    except (OSError, ValueError, KeyError, TypeError) as error:
        LOG.warning("Rain on wet ground not added: %s", error)
    return document


def collect(output: Path, now: datetime, reuse: bool) -> None:
    scars = json.loads(REFERENCE.read_text())["scars"]
    points = np.array([d["point"] for s in scars for d in s["drainages"]])
    short, long = newest(now, SHORT, 1, MAX_SHORT_AGE), newest(now, LONG, 6, MAX_LONG_AGE)
    hours = plan(now, short, long)
    runs = sorted({stamp(run) for _, run, _ in hours})
    if reuse:
        try:
            previous = json.loads(fetch(PUBLISHED + f"?check={int(now.timestamp())}"))
            if previous["schemaVersion"] == SCHEMA and previous["runs"] == runs and previous["hourEnds"][0] == stamp(hours[0][0]) \
                    and [(s["id"], len(s["over"])) for s in previous["scars"]] == [(s["id"], len(hours)) for s in scars]:
                write(output, add_wet_ground(add_radar(previous, scars, now), now))
                LOG.info("Kept the published comparison; no newer run")
                return
        except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
            LOG.info("Published comparison not reused: %s", error)
    with ThreadPoolExecutor(12) as pool:
        fields = list(pool.map(lambda entry: read_hour(entry[1], entry[2], points), hours))
    rain, on_snow = (np.array([f[i] for f in fields]) for i in (0, 1))
    ends, results, at = [end for end, _, _ in hours], [], 0
    for scar in scars:
        size = len(scar["drainages"])
        part = slice(at, at + size)
        limits = np.array([d["limit"] for d in scar["drainages"]])
        results.append({"id": scar["id"], "drainages": size, **judge(limits, rain[:, part], on_snow[:, part], ends)})
        at += size
    write(output, add_wet_ground(add_radar({"schemaVersion": SCHEMA, "generatedAt": stamp(now), "source": "https://rapidrefresh.noaa.gov/hrrr/", "runs": runs,
                   "hourEnds": [stamp(end) for end in ends], "scars": results}, scars, now), now))
    LOG.info("Burn scars from %s: %s", runs, {r["id"]: (len(r["reached"]), r["drainages"], r["peakHour"], r["worstHourEnd"], r["rainOnSnow"]) for r in results})


def write(path: Path, document: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(document, separators=(",", ":"), allow_nan=False))
    os.replace(temporary, path)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("site/data/burn-scars-latest.json"))
    parser.add_argument("--reuse-published", action="store_true")
    options = parser.parse_args()
    collect(options.output, datetime.now(timezone.utc), options.reuse_published)
