"""Build the fixed burn scar reference (site/data/burn-scars.json) from the public USGS postfire debris-flow assessments.

Run once per new assessment, not on a schedule. Download each archive from the ScienceBase page listed in SCARS, unpack it, then:
  python3 scripts/build-burn-scars.py --garnet DIR --basin DIR --salt DIR      (needs shapely and pyshp)
Every small drainage keeps the rain rate at which USGS gives a debris flow an even chance (I60_50, mm in an hour), as inches.
"""
import argparse
from collections import Counter
import json
from pathlib import Path

import shapefile
import shapely
from shapely.geometry import mapping, shape

OUTPUT = Path(__file__).resolve().parents[1] / "site/data/burn-scars.json"
MM = 25.4
SCARS = {
    "garnet": {"id": "burn-scar-garnet-2025", "fire": "GARNET", "name": "Garnet burn scar", "burned": "2025-08-24", "issued": "2025-09-24",
               "source": "https://www.sciencebase.gov/catalog/item/68d406ced4be023091a48085"},
    "basin": {"id": "burn-scar-basin-2024", "fire": "BASIN", "name": "Basin burn scar", "burned": "2024-06-26", "issued": "2024-07-29",
              "source": "https://www.sciencebase.gov/catalog/item/68c492d1d4be021a00d8cc38"},
    "salt": {"id": "burn-scar-salt-2025", "fire": "SALT", "name": "Salt burn scar", "burned": "2025-09-02", "issued": "2025-09-25",
             "source": "https://www.sciencebase.gov/catalog/item/68d575a8d4be0223320027b4"},
}


def records(folder: Path, part: str) -> list[tuple[dict, dict]]:
    """(attributes, geometry) from either format USGS has used."""
    found = [*folder.glob(f"{part}.geojson"), *folder.glob(f"*-{part}.shp")]
    if len(found) != 1:
        raise ValueError(f"Expected one {part} file in {folder}")
    if found[0].suffix == ".shp":
        return [(r.record.as_dict(), r.shape.__geo_interface__) for r in shapefile.Reader(str(found[0])).shapeRecords()]
    return [(f["properties"], f["geometry"]) for f in json.loads(found[0].read_text())["features"]]


def outline(geometry, tolerance: float) -> list:
    """Polygons with coordinates rounded to about 10 m; holes under about 2 hectares are dropped."""
    simple = shapely.make_valid(shapely.simplify(shapely.make_valid(geometry), tolerance))
    parts = [p for p in getattr(simple, "geoms", [simple]) if p.geom_type == "Polygon"]
    kept = [shapely.Polygon(p.exterior, [r for r in p.interiors if shapely.Polygon(r).area > 2e-6]) for p in parts]
    return [[[[round(x, 4), round(y, 4)] for x, y in ring] for ring in mapping(p)["coordinates"]] for p in kept]


def build(key: str, folder: Path) -> dict:
    drainages = []
    for attributes, geometry in records(folder, "basins"):
        area, limit = shape(geometry), float(attributes["I60_50"]) / MM
        if not .1 < limit < 40:
            raise ValueError(f"Unexpected limit {limit} in {folder}")
        point = shapely.make_valid(area).representative_point()
        drainages.append({"point": [round(point.x, 4), round(point.y, 4)], "limit": round(limit, 3), "area": outline(area, .0003)})
    perimeter = shapely.union_all([shapely.make_valid(shape(g)) for _, g in records(folder, "perimeter")])
    return {**SCARS[key], "outline": {"type": "MultiPolygon", "coordinates": outline(perimeter, .0004)}, "drainages": drainages}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in SCARS:
        parser.add_argument(f"--{key}", type=Path, required=True)
    options = vars(parser.parse_args())
    scars = [build(key, options[key]) for key in SCARS]
    document = {"schemaVersion": 1, "limitMeaning": "Rain in one hour, in inches, at which USGS gave a debris flow a 50% chance right after the fire.",
                "scars": scars}
    OUTPUT.write_text(json.dumps(document, separators=(",", ":")))
    print(Counter({s["id"]: len(s["drainages"]) for s in scars}), OUTPUT.stat().st_size)
