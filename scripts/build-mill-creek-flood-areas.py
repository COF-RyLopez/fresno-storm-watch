"""Turn the Mill Creek trial model runs into the flood areas Command draws. docs/mill-creek-flood-areas.md has the method.

Run once and commit the output:
  python scripts/build-mill-creek-flood-areas.py max-depth-cm.npz buildings.geojson
max-depth-cm.npz holds one grid of greatest depth (cm) per run; buildings.geojson holds Overture building footprints.
Only where water reached is written. The depths stay out of the published file on purpose: they have not been confirmed.
Needs numpy, scipy, rasterio, shapely and pyproj.
"""

import json
from pathlib import Path
import sys

import numpy as np
from pyproj import Transformer
from rasterio.features import shapes
from rasterio.transform import from_origin
from scipy import ndimage
import shapely
from shapely.geometry import mapping, shape

OUTPUT = Path(__file__).resolve().parents[1] / "site/data/mill-creek-flood-areas.json"
FLOWS = (4000, 7000, 12300, 18500, 21400)  # cubic feet per second
WET_CM = 10  # shallower water than this is left out
# The stretch the model can speak for: below the inflow point, above the gauge weir (the Kings River is not modeled).
WEST, EAST = 291150, 295950
SMALLEST_PATCH = 30  # cells, about 5,000 sq ft
SQ_M_PER_ACRE = 4046.86


def wet_area(depth, west, north, cell):
    x = west + (np.arange(depth.shape[1]) + 0.5) * cell
    wet = (depth > WET_CM) & (x > WEST) & (x < EAST)
    labels, _ = ndimage.label(wet, np.ones((3, 3)))
    sizes = np.bincount(labels.ravel())
    wet &= sizes[labels] >= SMALLEST_PATCH
    holes, _ = ndimage.label(~wet)
    wet |= np.bincount(holes.ravel())[holes] < 15  # specks of dry ground smaller than about 2,600 sq ft
    transform = from_origin(west, north, cell, cell)
    parts = [shape(g) for g, _ in shapes(wet.astype("u1"), mask=wet, transform=transform)]
    return shapely.make_valid(shapely.union_all(parts).simplify(4))


def polygons(geometry):
    return [p for p in shapely.get_parts(geometry) if p.geom_type == "Polygon" and p.area > 100]


def main(depths, buildings):
    data = np.load(depths)
    west, north, cell = (int(v) for v in data["west_north_cell"])
    out = Transformer.from_crs(26911, 4326, always_xy=True).transform
    into = Transformer.from_crs(4326, 26911, always_xy=True).transform
    move = lambda g, f: shapely.transform(g, lambda a: np.column_stack(f(a[:, 0], a[:, 1])))
    houses = [move(shape(f["geometry"]), into) for f in json.loads(Path(buildings).read_text())["features"]]
    sizes, features, reached = [], [], shapely.Polygon()
    for cfs in FLOWS:
        # A bigger flow always covers at least what the smaller one did, so each step adds only the newly reached ground.
        area = shapely.union(reached, wet_area(data[f"cfs{cfs}"], west, north, cell))
        for part in polygons(shapely.difference(area, reached)):
            geometry = mapping(shapely.set_precision(move(part, out), 1e-6))
            if geometry["type"] == "Polygon":
                features.append({"type": "Feature", "properties": {"cfs": cfs}, "geometry": geometry})
        reached = area
        inside = sum(shapely.intersection(h, area).area >= h.area / 2 for h in houses)
        sizes.append({"cfs": cfs, "acres": round(area.area / SQ_M_PER_ACRE), "buildings": int(inside)})
        print(sizes[-1])
    document = {"schemaVersion": 1, "modeled": "2026-12-27", "ground": "summer 2022", "sizes": sizes, "features": features}
    OUTPUT.write_text(json.dumps(document, separators=(",", ":")) + "\n")
    print(OUTPUT.stat().st_size, "bytes,", len(features), "shapes")


if __name__ == "__main__":
    main(*sys.argv[1:3])
