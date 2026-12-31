#!/usr/bin/env python3
"""Build site/data/creek-watersheds.json: the watershed, creek line and high ground above each CNRFC creek point.

Public sources, no login: USGS NLDI (upstream basin and main stem at each gauge) and USGS 3DEP elevation. The land does not
change with the weather, so the result is committed and this runs only when a creek is added or the detail should change:
    pip install shapely contourpy numpy pillow
    python3 -I scripts/build-creek-watersheds.py site/data/creek-watersheds.json
"""
import io, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from contourpy import FillType, contour_generator
from PIL import Image
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, mapping, shape
from shapely.ops import linemerge, substring, unary_union

# id: (name, NHDPlus comid at the gauge, gauge longitude, latitude)
CREEKS = {
    "MLPC1": ("Mill Creek", 14907219, -119.3409, 36.819),
    "LTDC1": ("Little Dry Creek", 19791931, -119.729557, 36.934193),
    "LGCC1": ("Los Gatos Creek", 14883269, -120.4707116, 36.21467719),
    "WARC1": ("Warthan Creek", 14883693, -120.44333333, 36.09805556),
    "LGAC1": ("Lower Los Gatos Creek", 17150416, -120.20888889, 36.16694444),
    "PNEC1": ("Panoche Creek", 19784451, -120.6321186, 36.65245145),
}
# Points inside another point's basin: the lower watershed is drawn without them, so no land is colored twice.
INSIDE = {"LGAC1": ["LGCC1", "WARC1"]}
# Name spots picked by hand where the middle of the land is under the creek's own card or the City of Coalinga.
LABELS = {"LGCC1": (-120.625, 36.27), "WARC1": (-120.59, 36.075), "LGAC1": (-120.33, 36.045)}
# Creek points that share one Command record: one outline around all their land, for the areas to watch.
TOGETHER = [["LGCC1", "WARC1", "LGAC1"]]
HEIGHTS = range(2000, 7001, 500)
OUTLINE, HIGH, LINE = .0012, .0015, .0006  # degrees kept when simplifying
SLIVER = 2e-5  # square degrees, about 0.08 square miles
NLDI = "https://api.water.usgs.gov/nldi/linked-data/comid/%d/%s"
DEM = ("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=%f,%f,%f,%f"
       "&bboxSR=4326&imageSR=4326&size=%d,%d&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image")


def read(url, good=lambda b: True):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "storm-check"}), timeout=40) as r:
                body = r.read()
            if good(body):
                return body
        except OSError as error:
            print("retry", error, file=sys.stderr)
        time.sleep(2)
    raise SystemExit("Could not read " + url)


def polygons(g):
    parts = [g] if isinstance(g, Polygon) else [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon)]
    return MultiPolygon([p for p in parts if p.area >= SLIVER])


def outline(item):
    creek, (_, comid, _, _) = item
    doc = json.loads(read(NLDI % (comid, "basin?simplified=true&splitCatchment=false")))
    return creek, unary_union([shape(f["geometry"]).buffer(0) for f in doc["features"]])


def stem(item):
    """The creek's main stem, from the headwaters to the gauge."""
    creek, (_, comid, lon, lat) = item
    doc = json.loads(read(NLDI % (comid, "navigation/UM/flowlines?distance=200")))
    line = linemerge([shape(f["geometry"]) for f in doc["features"]])
    if not isinstance(line, LineString):
        line = max(line.geoms, key=lambda part: part.length)
    gauge = Point(lon, lat)
    ends = [Point(line.coords[0]).distance(gauge), Point(line.coords[-1]).distance(gauge)]
    if ends[0] < ends[1]:
        line = LineString(line.coords[::-1])
    return creek, substring(line, 0, line.project(gauge))


def high_ground(basin):
    """Land at or above each height, as {feet: shape}."""
    west, south, east, north = basin.bounds
    width = 900
    height = min(1500, round(width * (north - south) / (east - west) * 1.0))
    grid = np.array(Image.open(io.BytesIO(read(DEM % (west, south, east, north, width, height), lambda b: b[:2] in (b"II", b"MM"))))).astype(float) * 3.28084
    if grid.shape != (height, width):
        raise SystemExit(f"Elevation came back as {grid.shape}, not {(height, width)}")
    x = west + (np.arange(width) + .5) / width * (east - west)
    y = north - (np.arange(height) + .5) / height * (north - south)
    lines = contour_generator(x, y, grid, fill_type=FillType.OuterOffset)
    found = {}
    for feet in HEIGHTS:
        points, offsets = lines.filled(feet, 30000)
        parts = []
        for p, o in zip(points, offsets):
            rings = [p[a:b] for a, b in zip(o[:-1], o[1:])]
            parts.append(Polygon(rings[0], [r for r in rings[1:] if len(r) > 3]).buffer(0))
        land = polygons(unary_union(parts).intersection(basin).simplify(HIGH).buffer(0)) if parts else None
        if land and not land.is_empty:
            found[feet] = land
    return found


def rounded(g):
    def walk(v):
        return [walk(i) for i in v] if isinstance(v[0], (list, tuple)) else [round(v[0], 4), round(v[1], 4)]
    m = mapping(g)
    return {"type": m["type"], "coordinates": walk(m["coordinates"])}


def together(lands):
    """One edge around neighbouring watersheds: closes the slivers simplifying left between them, and any holes."""
    whole = unary_union([land.buffer(.0015) for land in lands]).buffer(-.0015)
    return polygons(unary_union([Polygon(p.exterior) for p in polygons(whole).geoms]).simplify(OUTLINE).buffer(0))


def main(path):
    with ThreadPoolExecutor(6) as pool:
        basins, stems = dict(pool.map(outline, CREEKS.items())), dict(pool.map(stem, CREEKS.items()))
    features = []
    for creek, (name, _, lon, lat) in CREEKS.items():
        land = basins[creek]
        for other in INSIDE.get(creek, []):
            land = land.difference(basins[other])
        land = polygons(land)
        # The biggest piece holds the name, well inside its edges.
        label = max(land.geoms, key=lambda p: p.area).buffer(-.01)
        label = (max(label.geoms, key=lambda p: p.area) if hasattr(label, "geoms") else label).representative_point()
        if creek in LABELS:
            label = Point(LABELS[creek])
            assert land.contains(label), creek
        def add(kind, geometry, **more):
            features.append({"type": "Feature", "properties": {"kind": kind, "creek": creek, **more}, "geometry": rounded(geometry)})
        add("watershed", polygons(land.simplify(OUTLINE).buffer(0)), name=name, label=[round(label.x, 4), round(label.y, 4)])
        add("creek", stems[creek].simplify(LINE))
        for feet, high in high_ground(land).items():
            add("high", high, feet=feet)
        print(creek, name, round(land.area / basins[creek].area, 2), file=sys.stderr)
    for creeks in TOGETHER:
        lands = [shape(f["geometry"]) for f in features if f["properties"]["kind"] == "watershed" and f["properties"]["creek"] in creeks]
        features.append({"type": "Feature", "properties": {"kind": "area", "creeks": creeks}, "geometry": rounded(together(lands))})
    with open(path, "w") as out:
        json.dump({"type": "FeatureCollection", "source": "USGS NLDI basins and flowlines; USGS 3DEP elevation", "features": features}, out, separators=(",", ":"))
        out.write("\n")


main(sys.argv[1])
