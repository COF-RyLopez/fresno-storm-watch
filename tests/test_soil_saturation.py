"""Offline checks for the ground saturation collector."""
from datetime import datetime, timezone
from pathlib import Path
import runpy
from types import SimpleNamespace
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
soil = SimpleNamespace(**runpy.run_path(str(ROOT / "scripts" / "collect-soil-saturation.py")))
SHAPE = (soil.ROWS, soil.COLUMNS)
HOUR = 3600


def tag(**changes):
    values = "1 8 2 0 180 255 255 1 0 1 0 0 1 0 -1 2026 12 26 18 0 0 1 0 1 255 1 6 1 0"  # from a WPC file
    return {"GRIB_UNIT": "[kg/(m^2)]", "GRIB_PDS_PDTN": "8", "GRIB_VALID_TIME": "1798308000",
            "GRIB_PDS_TEMPLATE_ASSEMBLED_VALUES": values} | changes


class SoilSaturationTests(unittest.TestCase):
    def test_places_land_on_the_model_grid(self):
        # Cell centre of (row 0, column 0), worked out from the x and y arrays inside a National Water Model file.
        longitude, latitude = soil.cell_centers()
        x, y = soil.transform(soil.PLACE_CRS, soil.GRID_CRS, [longitude[0, 0]], [latitude[0, 0]])
        self.assertAlmostEqual(x[0], -2303499.25 + soil.COLUMN * 1000, places=2)
        self.assertAlmostEqual(y[0], -1919500.375 + soil.ROW * 1000, places=2)
        for place in soil.PLACES.values():
            row, column = (int(v) for v in soil.grid_index(*place))
            self.assertLess(abs(longitude[row, column] - place[0]), .01)
            self.assertLess(abs(latitude[row, column] - place[1]), .01)
        with self.assertRaises(ValueError):
            soil.grid_index(-124, 40)

    def test_winter_comparison_matches_the_window_and_rises_with_level(self):
        normal = soil.load_normal()
        known = np.isfinite(normal).all(axis=0)
        self.assertGreater(known.mean(), .97)
        self.assertTrue((np.diff(normal[:, known], axis=0) >= 0).all())

    def test_rank_counts_levels_reached_and_keeps_missing_apart_from_dry(self):
        normal = np.broadcast_to(np.array([20, 40, 60, 80.])[:, None], (4, 5)).copy()
        self.assertEqual(soil.rank(np.array([10, 40, 65, 99, np.nan]), normal).tolist(), [0, 2, 3, 4, -1])
        normal[0, 0] = np.nan
        self.assertEqual(soil.rank(np.full(5, 99.), normal)[0], -1)

    def test_a_rain_file_must_be_the_six_hour_total_its_name_says(self):
        run = datetime(2026, 12, 26, 12, tzinfo=timezone.utc)
        self.assertEqual(soil.rain_period(tag(), run, 6), 1798308000)
        three_hours = tag()["GRIB_PDS_TEMPLATE_ASSEMBLED_VALUES"].replace("1 6 1 0", "1 3 1 0")
        for wrong, hours in ((tag(), 12), (tag(GRIB_UNIT="[m]"), 6), (tag(GRIB_PDS_TEMPLATE_ASSEMBLED_VALUES=three_hours), 6)):
            with self.assertRaises(ValueError):
                soil.rain_period(wrong, run, hours)

    def test_days_need_four_back_to_back_periods_that_are_not_over(self):
        ends = [h * HOUR for h in (6, 12, 18, 24, 30, 42)]
        self.assertEqual(soil.day_windows(ends, 0), [(0, 1, 2, 3), (1, 2, 3, 4)])
        self.assertEqual(soil.day_windows(ends, 24 * HOUR), [(1, 2, 3, 4)])

    def test_flag_needs_both_the_rain_and_wet_ground_and_uses_the_ground_before_that_day(self):
        ends = [h * HOUR for h in (6, 12, 18, 24, 30, 36, 42, 48)]
        inches = np.zeros((8, *SHAPE), np.float32)
        inches[:4, 0, :3] = .25          # exactly 1 inch on the first day
        inches[4:, 1, :3] = .5           # 2 inches on the second day
        inches[2, 2, 0] = np.nan         # part of the forecast is missing here
        now, later = np.zeros(SHAPE, np.int8), np.zeros(SHAPE, np.int8)
        now[0] = [4] + [3] + [2] * (soil.COLUMNS - 2)
        later[1, 0], later[1, 1] = 3, 2
        now[3, 0] = -1
        county = np.zeros(SHAPE, bool)
        county[1, 0] = True
        level, most, start, end, first = soil.flag_rain(ends, inches, [(0, now), (24 * HOUR, later)], 0, county)
        self.assertEqual(level[0, :3].tolist(), [1, 1, 0])
        self.assertEqual(level[1, :3].tolist(), [2, 0, 0], "dry now, wet by the day the rain falls")
        self.assertEqual((level[2, 0], level[3, 0], level[4, 0]), (-1, -1, 0), "unknown is not the same as no flag")
        self.assertEqual((float(most[1, 0]), start, end, first), (2, 0, 48 * HOUR, 24 * HOUR))
        with self.assertRaises(ValueError):
            soil.flag_rain(ends, inches, [(0, now)], 60 * HOUR, county)

    def test_each_day_of_a_scar_is_judged_on_its_own_ground_and_never_guessed(self):
        noon = 12 * HOUR
        ends = [noon + h * HOUR for h in range(6, 78, 6)]  # three days from 12 UTC
        points = np.array([(-119.1, 36.95), (-119.14, 36.89)])
        row, column = soil.grid_index(points[:, 0], points[:, 1])
        inches = np.zeros((12, *SHAPE), np.float32)
        inches[0:8] = .25                       # an inch on each of the first two days
        inches[9, row[1], column[1]] = np.nan   # the third day is incomplete
        dry, wet = np.zeros(SHAPE, np.int8), np.full(SHAPE, 4, np.int8)
        half = dry.copy()
        half[row[0], column[0]] = 3
        days = soil.scar_days(ends, inches, [(noon, half), (noon + 24 * HOUR, wet)], noon, points)
        self.assertEqual([(d["start"], d["share"], d["rain"]) for d in days], [("1970-01-01T12:00:00Z", .5, 1.0), ("1970-01-02T12:00:00Z", 1.0, 1.0)])

    def test_picture_is_the_right_way_up_and_leaves_unjudged_cells_clear(self):
        classes = np.full(SHAPE, -1, np.int8)
        row, _ = soil.grid_index(-119.6, 36.8)
        classes[int(row):] = 0  # rows run south to north
        image = np.asarray(soil.picture(classes, ["#112233"]))
        middle = image[:, image.shape[1] // 2]
        self.assertEqual(middle[0].tolist(), [0x11, 0x22, 0x33, 255])
        self.assertEqual(middle[-1, 3], 0)

    def test_file_addresses(self):
        moment = datetime(2023, 3, 10, 6, tzinfo=timezone.utc)
        self.assertTrue(soil.land_url(moment).endswith("nwm.20230310/analysis_assim/nwm.t06z.analysis_assim.land.tm00.conus.nc"))
        self.assertTrue(soil.forecast_url(moment, 24).endswith("medium_range_blend/nwm.t06z.medium_range_blend.land.f024.conus.nc"))


if __name__ == "__main__":
    unittest.main()
