"""Offline checks for the SNODAS snowpack collector."""
from datetime import date
import json
import runpy
from pathlib import Path
import unittest
from types import SimpleNamespace

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
collector = SimpleNamespace(**runpy.run_path(str(ROOT / "scripts" / "collect-snodas.py")))
SHAPE = (600, 600)
DEPTH = collector.PRODUCTS["1036"][1]


def header(**changes):
    text = {"Description": DEPTH, "Data units": "Meters / 1000.000000", "Data bytes per pixel": "2",
            "Data slope": "1.0", "Data intercept": "0.0", "No data value": "-9999.0",
            "Number of rows": "602", "Number of columns": "603", "X-axis resolution": "0.00833333333333300",
            "Minimum x-axis coordinate": "-122.0166666667", "Maximum y-axis coordinate": "40.0083333333",
            "Start year": "2026", "Start month": "12", "Start day": "22", "Start hour": "6"}
    return text | changes


class SnodasTests(unittest.TestCase):
    def test_grid_is_cropped_by_its_own_header_and_missing_is_not_zero(self):
        raw = np.zeros((602, 603), dtype=">i2")
        raw[1, 2], raw[1, 3] = 254, -9999
        grid = collector.decode(raw.tobytes(), header(), date(2026, 12, 22), DEPTH)
        self.assertEqual(grid.shape, SHAPE)
        self.assertEqual(grid[0, 0], 254)
        self.assertTrue(np.isnan(grid[0, 1]))
        self.assertEqual(grid[0, 2], 0)

    def test_wrong_day_units_size_or_alignment_is_rejected(self):
        raw = np.zeros((602, 603), dtype=">i2").tobytes()
        for changed in ({"Start day": "21"}, {"Data units": "Meters"}, {"Number of rows": "601"},
                        {"Minimum x-axis coordinate": "-122.0125"}):
            with self.assertRaises(ValueError):
                collector.decode(raw, header(**changed), date(2026, 12, 22), DEPTH)

    def test_watershed_masks_match_published_drainage_areas(self):
        areas = np.broadcast_to(collector.cell_areas(SHAPE)[:, None], SHAPE)
        for feature in json.loads(collector.WATERSHEDS.read_text(encoding="utf-8"))["features"]:
            mask = collector.polygon_mask(feature["geometry"], SHAPE)
            published = feature["properties"]["publishedAreaSqMi"]
            self.assertAlmostEqual(areas[mask].sum() / 2589988.11 / published, 1, delta=.005)

    def test_totals_convert_to_acre_feet_and_refuse_partial_watersheds(self):
        mask = np.zeros(SHAPE, dtype=bool)
        mask[300:320, 300:320] = True
        water, previous = np.full(SHAPE, 304.8), np.full(SHAPE, 152.4)  # one foot, then half a foot
        acres = np.broadcast_to(collector.cell_areas(SHAPE)[:, None], SHAPE)[mask].sum() / 4046.8564
        total = collector.basin_totals(water, previous, {"A": mask})["A"]
        self.assertAlmostEqual(total["waterAcreFeet"] / acres, 1, places=4)
        self.assertAlmostEqual(total["changeAcreFeet"] / acres, .5, places=4)
        self.assertEqual((total["meanWaterInches"], total["snowCoveredPercent"]), (12, 100))
        self.assertIsNone(collector.basin_totals(water, None, {"A": mask})["A"]["changeAcreFeet"])
        water[300, 300:304] = np.nan  # 1%: a reservoir surface
        self.assertIsNotNone(collector.basin_totals(water, previous, {"A": mask})["A"])
        water[301, 300] = np.nan
        self.assertIsNone(collector.basin_totals(water, previous, {"A": mask})["A"])

    def test_change_colors_separate_gain_loss_little_change_and_no_snow(self):
        inch = collector.MM_PER_INCH
        depth = np.array([[30, 2, 10, 0, 0, np.nan]]) * inch
        previous = np.array([[0, 2, 30, 3, 0, 5]]) * inch
        colors = ["#%02x%02x%02x" % tuple(p[:3]) if p[3] else None for p in collector.change_image(depth, previous)[0]]
        self.assertEqual(colors, ["#1d3fa0", "#b4b8ba", "#b3470b", "#f5bd85", None, None])

    def test_mercator_image_keeps_latitudes_in_place(self):
        rgba = np.zeros((*SHAPE, 4), dtype=np.uint8)
        rgba[:300] = 255  # north of 37.5
        image = collector.to_mercator(rgba)
        y = lambda latitude: np.arcsinh(np.tan(np.radians(latitude)))
        expected = (y(40) - y(37.5)) / (y(40) - y(35))
        self.assertAlmostEqual((image[:, 0, 0] == 255).mean(), expected, delta=.001)


if __name__ == "__main__":
    unittest.main()
