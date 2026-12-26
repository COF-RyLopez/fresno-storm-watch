"""Build scripts/soil-saturation-normal.png: how wet each 1 km cell's top 16 inches usually are in winter.

Run once, by hand; the collector only reads the result. It samples NOAA's National Water Model v3.0 retrospective every fifth
day from November through March, 1993-94 to 2022-23, and keeps four levels per cell. The retrospective publishes soil
moisture but not percent full, so it is divided by the pore space in the operational v3.0 files, where both are published.
Needs scripts/ndfd-snow-requirements.txt plus numcodecs==0.18.0 and h5py. Downloads about 5 GB in a few minutes.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import io
from pathlib import Path
import runpy
from types import SimpleNamespace
from urllib.request import urlopen

import h5py
from numcodecs import Zstd
import numpy as np
from PIL import Image

soil = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name("collect-soil-saturation.py"))))
ARCHIVE = "https://noaa-nwm-retrospective-3-0-pds.s3.amazonaws.com/CONUS/zarr/ldasout.zarr/SOIL_M"
START, STEP = datetime(1979, 2, 1, 3), timedelta(hours=3)
CHUNK_TIMES, CHUNK_CELLS = 224, 350
WINTERS = range(1993, 2023)
LAYERS = ((0, .25), (1, .75))  # 0-10 cm and 10-40 cm, by thickness
PORES_FROM = datetime(2026, 12, 26, 12)


def layered(read) -> np.ndarray:
    return sum(weight * read(layer) for layer, weight in LAYERS)


def pore_space() -> np.ndarray:
    url = soil.land_url(PORES_FROM)
    with urlopen(url, timeout=120) as response, h5py.File(io.BytesIO(response.read())) as source:
        window = source["SOIL_M"][0, soil.ROW:soil.ROW + soil.ROWS, :, soil.COLUMN:soil.COLUMN + soil.COLUMNS]
    moisture = np.where(window < 0, np.nan, window * .01)
    return layered(lambda layer: moisture[:, layer]) / soil.read_window(url)


def chunk(time: int, row: int, layer: int, column: int) -> np.ndarray:
    with urlopen(f"{ARCHIVE}/{time}.{row}.{layer}.{column}", timeout=60) as response:
        raw = Zstd().decode(response.read())
    values = np.frombuffer(raw, "<i4").reshape(CHUNK_TIMES, CHUNK_CELLS, CHUNK_CELLS)
    return np.where(values < 0, np.nan, values * .01).astype(np.float32)


def winter(year: int) -> np.ndarray:
    days = [datetime(year, 11, 1, 12) + timedelta(days=5 * n) for n in range(31)]
    days = [day for day in days if day < datetime(2023, 2, 1) and day < datetime(year + 1, 4, 1)]
    places = [divmod((day - START) // STEP, CHUNK_TIMES) for day in days]
    total = np.zeros((len(days), soil.ROWS, soil.COLUMNS), np.float32)
    bottom, left = soil.ROW, soil.COLUMN
    for time in sorted({place[0] for place in places}):
        for row in range(bottom // CHUNK_CELLS, (bottom + soil.ROWS - 1) // CHUNK_CELLS + 1):
            for column in range(left // CHUNK_CELLS, (left + soil.COLUMNS - 1) // CHUNK_CELLS + 1):
                y0, y1 = max(bottom, row * CHUNK_CELLS), min(bottom + soil.ROWS, (row + 1) * CHUNK_CELLS)
                x0, x1 = max(left, column * CHUNK_CELLS), min(left + soil.COLUMNS, (column + 1) * CHUNK_CELLS)
                part = layered(lambda layer: chunk(time, row, layer, column)[
                    :, y0 - row * CHUNK_CELLS:y1 - row * CHUNK_CELLS, x0 - column * CHUNK_CELLS:x1 - column * CHUNK_CELLS])
                for index, (block, offset) in enumerate(places):
                    if block == time:
                        total[index, y0 - bottom:y1 - bottom, x0 - left:x1 - left] = part[offset]
    return total


def main() -> None:
    with ThreadPoolExecutor(6) as pool:
        samples = np.concatenate(list(pool.map(winter, WINTERS)))
    full = np.clip(samples / pore_space(), 0, 1)
    levels = np.quantile(full, [value / 100 for value in soil.LEVELS], axis=0)
    known = np.isfinite(levels).all(axis=0)
    # Whole percent; 255 marks a cell with no soil (water).
    grid = np.where(known, np.rint(np.nan_to_num(levels) * 100), 255).astype(np.uint8)
    Image.fromarray(np.moveaxis(grid, 0, -1), "RGBA").save(soil.NORMAL, optimize=True)
    print(f"{len(samples)} sampled days, {known.mean():.1%} of cells with soil")


if __name__ == "__main__":
    main()
