"""Offline checks of the GFS wide-view collector: message identity, crop placement and packing."""
import runpy
from pathlib import Path
from types import SimpleNamespace
import unittest

import numpy as np

gfs = SimpleNamespace(**runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts" / "collect-gfs-wide.py")))

INDEX = """14:660:d=2026122306:GUST:surface:12 hour fcst:
596:42534:d=2026122306:APCP:surface:6-12 hour acc fcst:
597:42571:d=2026122306:APCP:surface:0-12 hour acc fcst:
598:42600:d=2026122306:ACPCP:surface:6-12 hour acc fcst:
"""


class GfsWideTests(unittest.TestCase):
    def test_reads_the_six_hour_amount_and_not_the_running_total(self):
        self.assertEqual(gfs.find_message(INDEX, "APCP", "surface", "6-12 hour acc fcst"), (42534, 42570))
        with self.assertRaises(ValueError):
            gfs.find_message(INDEX, "APCP", "surface", "12-18 hour acc fcst")

    def test_the_repeated_first_period_is_the_only_repeat_accepted(self):
        twice = "\n".join(f"{n}:{n * 100}:d=2026122306:APCP:surface:0-6 hour acc fcst:" for n in (1, 2)) + "\n3:300:d=x:CSNOW:surface:x:\n"
        self.assertEqual(gfs.find_message(twice, "APCP", "surface", "0-6 hour acc fcst"), (100, 199))
        with self.assertRaises(ValueError):
            gfs.find_message(twice.replace("0-6", "6-12"), "APCP", "surface", "6-12 hour acc fcst")

    def test_crop_puts_each_cell_at_its_own_latitude_and_longitude(self):
        lat = 90 - np.arange(721) * .25
        lon = np.arange(1440) * .25
        rows, columns = np.meshgrid(lat, lon, indexing="ij")
        self.assertEqual(gfs.SHAPE, (181, 381))
        latitude, longitude = gfs.crop(rows.ravel()), gfs.crop(columns.ravel())
        self.assertEqual((latitude[0, 0], latitude[-1, 0]), (60, 15))
        self.assertEqual((longitude[0, 0] - 360, longitude[0, -1] - 360), (-180, -85))
        fresno = round((60 - 36.75) / .25), round((-119.75 + 180) / .25)
        self.assertEqual((latitude[fresno], longitude[fresno] - 360), (36.75, -119.75))

    def test_missing_or_implausible_values_stop_the_run(self):
        grid = np.zeros(721 * 1440)
        grid[721 * 1440 // 4 + 900] = np.nan
        with self.assertRaises(ValueError):
            gfs.crop(np.full(721 * 1440, np.nan))
        with self.assertRaises(ValueError):
            gfs.encode_rain(np.array([[-1.]]))
        with self.assertRaises(ValueError):
            gfs.encode_wind(np.full((3, 3), 200.), np.zeros((3, 3)), np.zeros((3, 3)))

    def test_packing_round_trips_in_the_published_units(self):
        rain = np.frombuffer(gfs.encode_rain(np.array([[0., 25.4, .254]])), "<u2")
        self.assertEqual(rain.tolist(), [0, 1000, 10])
        body = gfs.encode_wind(np.full((3, 3), 10.), np.full((3, 3), -4.5), np.full((3, 3), 2.))
        self.assertEqual(len(body), 9 + 4 + 4)
        self.assertEqual(body[0], 22)
        self.assertEqual(np.frombuffer(body[9:], "i1").tolist(), [-9] * 4 + [4] * 4)

    def test_frames_reach_past_the_local_maps_until_the_next_run_is_up(self):
        self.assertGreaterEqual(max(gfs.WIND_LEADS), 48 + 12)
        self.assertGreaterEqual(max(gfs.RAIN_LEADS), 78 + 12)


if __name__ == "__main__":
    unittest.main()
