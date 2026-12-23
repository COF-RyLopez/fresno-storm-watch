"""Publish NOAA GFS rain and wind from the mid-Pacific to the Midwest, for the wide weather view (Python 3.12+).

The wide view continues the detailed local maps outward, so it uses the same measures over the same times: six-hour
accumulations on 00/06/12/18Z boundaries (as WPC) and hourly surface gusts with 10 m wind (as HRRR). Nothing is
interpolated in time. One coherent run is published; its manifest is written last.
"""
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
import time
from urllib.request import Request, urlopen

import gribberish
import numpy as np

SOURCE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
PUBLISHED = "https://cof-rylopez.github.io/fresno-storm-watch/data/gfs-wide/"
OUTPUT = Path(__file__).resolve().parents[1] / "site/data/gfs-wide"
VERSION = 1
NATIVE = (721, 1440)  # 0.25 degree, 90N to 90S, 0E eastward
WEST, SOUTH, EAST, NORTH, STEP = -180.0, 15.0, -85.0, 60.0, 0.25
SHAPE = (round((NORTH - SOUTH) / STEP) + 1, round((EAST - WEST) / STEP) + 1)
WIND_STRIDE = 2  # wind lines need direction, not detail: 0.5 degree
# Fixed for a run, so a published run can be reused unchanged. A run is used until it is about 12 h old, and the local
# maps reach 48 h (wind) and 78 h (rain) past now.
WIND_LEADS = range(3, 61)
RAIN_LEADS = range(6, 91, 6)
MAX_AGE = timedelta(hours=18)
MAX_MESSAGE = 3_000_000
MAX_FRAME = 400_000
MISSING_GUST, MISSING_WIND, MISSING_RAIN = 255, -128, 65535
MPH = 2.2369362920544
LOG = logging.getLogger("gfs-wide")


def read(url: str, limit: int, byte_range: tuple[int, int] | None = None) -> bytes:
    headers = {"Range": f"bytes={byte_range[0]}-{byte_range[1]}"} if byte_range else {}
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers=headers), timeout=20) as response:
                if byte_range and response.status != 206:
                    raise ValueError("Unexpected NOAA byte range")
                data = response.read(limit + 1)
            break
        except OSError as error:
            if attempt == 2 or getattr(error, "code", None) in (403, 404):
                raise
            time.sleep(1 + attempt)
    if len(data) > limit or (byte_range and len(data) != byte_range[1] - byte_range[0] + 1):
        raise ValueError("Unexpected NOAA response length")
    return data


def find_message(index: str, field: str, level: str, period: str) -> tuple[int, int]:
    """Byte range of one message; the period text is part of the identity, so 0-12 h rain is never read as 6-12 h."""
    rows = [line.split(":") for line in index.splitlines() if line]
    found = [i for i, row in enumerate(rows) if row[3:6] == [field, level, period]]
    # At hour 6 the six-hour amount and the running total cover the same 0-6 h, so NOAA lists that identity twice.
    if not found or len(found) > (2 if period.startswith("0-6 ") else 1) or found[0] + 1 >= len(rows):
        raise ValueError(f"GFS inventory changed: {field} {level} {period}")
    return int(rows[found[0]][1]), int(rows[found[0] + 1][1]) - 1


def crop(values: np.ndarray) -> np.ndarray:
    """Cut the region from the global grid: rows run south from 60N, columns run east from 180W."""
    grid = np.asarray(values, dtype=np.float64).reshape(NATIVE)
    top, left = round((90 - NORTH) / STEP), round((WEST % 360) / STEP)
    region = grid[top:top + SHAPE[0], left:left + SHAPE[1]]
    if region.shape != SHAPE or not np.isfinite(region).all():
        raise ValueError("GFS region is incomplete")
    return region


def encode_rain(millimetres: np.ndarray) -> bytes:
    """Thousandths of an inch, unsigned 16-bit little-endian."""
    if millimetres.min() < -0.01 or millimetres.max() > 1000:
        raise ValueError("Implausible GFS rain")
    return np.rint(np.maximum(millimetres, 0) / 25.4 * 1000).astype("<u2").tobytes()


def encode_wind(gust: np.ndarray, u: np.ndarray, v: np.ndarray) -> bytes:
    """Gust in whole mph (unsigned 8-bit), then 10 m u and v in half metres per second (signed 8-bit) at half the grid."""
    if gust.min() < 0 or gust.max() > 110 or np.hypot(u, v).max() > 100:
        raise ValueError("Implausible GFS wind")
    parts = [np.minimum(np.rint(gust * MPH), 254).astype("u1").tobytes()]
    for component in (u, v):
        parts.append(np.clip(np.rint(component[::WIND_STRIDE, ::WIND_STRIDE] * 2), -127, 127).astype("i1").tobytes())
    return b"".join(parts)


def base_url(cycle: datetime, lead: int) -> str:
    return f"{SOURCE}/gfs.{cycle:%Y%m%d}/{cycle:%H}/atmos/gfs.t{cycle:%H}z.pgrb2.0p25.f{lead:03d}"


def field(cycle: datetime, lead: int, index: str, name: str, level: str, period: str) -> np.ndarray:
    byte_range = find_message(index, name, level, period)
    data = read(base_url(cycle, lead), MAX_MESSAGE, byte_range)
    return crop(gribberish.parse_grib_array(data, 0))


def frame(cycle: datetime, kind: str, lead: int) -> dict:
    index = read(base_url(cycle, lead) + ".idx", 200_000).decode("ascii")
    if kind == "rain":
        body = encode_rain(field(cycle, lead, index, "APCP", "surface", f"{lead - 6}-{lead} hour acc fcst"))
    else:
        period = f"{lead} hour fcst"
        body = encode_wind(field(cycle, lead, index, "GUST", "surface", period),
                           field(cycle, lead, index, "UGRD", "10 m above ground", period),
                           field(cycle, lead, index, "VGRD", "10 m above ground", period))
    packed = gzip.compress(body, 9, mtime=0)
    digest = sha256(packed).hexdigest()
    name = f"{cycle:%Y%m%d%H}-{kind}-f{lead:03d}-{digest[:12]}.gz"
    (OUTPUT / name).write_bytes(packed)
    end = cycle + timedelta(hours=lead)
    record = {"kind": kind, "lead": lead, "valid": end.isoformat(), "file": name, "sha256": digest, "bytes": len(packed)}
    if kind == "rain":
        record["start"] = (end - timedelta(hours=6)).isoformat()
    return record


def wanted() -> list[tuple[str, int]]:
    return [("rain", lead) for lead in RAIN_LEADS] + [("wind", lead) for lead in WIND_LEADS]


def reuse(url: str, manifest: dict, cycle: datetime) -> None:
    """Copy a published run after checking every file, so most deploys make no NOAA requests at all."""
    if [(f["kind"], f["lead"]) for f in manifest["frames"]] != wanted():
        raise ValueError("Published GFS frames changed")

    def copy(record: dict) -> None:
        digest = record["sha256"]
        name = f"{cycle:%Y%m%d%H}-{record['kind']}-f{record['lead']:03d}-{digest[:12]}.gz"
        if not re.fullmatch(r"[a-f0-9]{64}", digest) or record["file"] != name:
            raise ValueError("Invalid published GFS record")
        body = read(url + name, MAX_FRAME)
        if len(body) != record["bytes"] or sha256(body).hexdigest() != digest:
            raise ValueError("Published GFS file integrity check failed")
        (OUTPUT / name).write_bytes(body)

    with ThreadPoolExecutor(max_workers=12) as pool:
        list(pool.map(copy, manifest["frames"]))


def save(manifest: dict) -> None:
    temporary = OUTPUT / "latest.json.tmp"
    temporary.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    temporary.replace(OUTPUT / "latest.json")
    keep = {record["file"] for record in manifest["frames"]}
    for old in OUTPUT.glob("*.gz"):
        if re.fullmatch(r"\d{10}-(?:rain|wind)-f\d{3}-[a-f0-9]{12}\.gz", old.name) and old.name not in keep:
            old.unlink()


def collect(reuse_url: str | None) -> dict:
    started, now = time.monotonic(), datetime.now(timezone.utc)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    published = None
    if reuse_url:
        try:
            published = json.loads(read(reuse_url + "latest.json", 60_000))
        except (OSError, ValueError) as error:
            LOG.info("No published GFS run to reuse: %s", error)
    cycle = now.replace(minute=0, second=0, microsecond=0)
    cycle -= timedelta(hours=cycle.hour % 6)
    while now - cycle <= MAX_AGE:
        if isinstance(published, dict) and published.get("version") == VERSION and published.get("run") == cycle.isoformat():
            try:
                reuse(reuse_url, published, cycle)
                save(published)
                LOG.info("Reused published GFS run %s in %.1f s", cycle, time.monotonic() - started)
                return published
            except (OSError, ValueError, KeyError, TypeError) as error:
                LOG.info("Published GFS run did not verify: %s", error)
        try:
            read(base_url(cycle, max(RAIN_LEADS)) + ".idx", 200_000)  # the last file we need is up, so the run is complete
            with ThreadPoolExecutor(max_workers=12) as pool:
                frames = list(pool.map(lambda item: frame(cycle, *item), wanted()))
            break
        except (OSError, ValueError) as error:
            LOG.info("GFS run %s not usable, trying the one before: %s", cycle, error)
            cycle -= timedelta(hours=6)
    else:
        raise ValueError("No complete GFS run in the last 18 hours")
    manifest = {"version": VERSION, "run": cycle.isoformat(), "product": "NOAA GFS 0.25 degree", "source": SOURCE,
                "grid": {"west": WEST, "north": NORTH, "step": STEP, "width": SHAPE[1], "height": SHAPE[0], "windStride": WIND_STRIDE},
                "units": {"rain": "0.001 in per 6 h", "gust": "mph", "wind": "0.5 m/s"}, "frames": frames}
    save(manifest)
    LOG.info("GFS run %s: %d frames, %.1f MB, %.1f s", cycle, len(frames), sum(f["bytes"] for f in frames) / 1e6, time.monotonic() - started)
    return manifest


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reuse-published", action="store_true")
    args = parser.parse_args()
    try:
        collect(PUBLISHED if args.reuse_published else None)
    except Exception as error:  # an optional layer: the local maps still work without it
        LOG.exception("GFS wide collection failed")
        print(f"::warning title=GFS wide view unavailable::{type(error).__name__}; maps show the local forecast only")
