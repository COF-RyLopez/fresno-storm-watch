import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path
import unittest

import numpy as np

SPEC = importlib.util.spec_from_file_location("satellite_water", Path(__file__).resolve().parents[1] / "scripts/collect-satellite-water.py")
water = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(water)


def item(stamp):
    return {"properties": {"datetime": stamp}, "assets": {}}


class SatelliteWaterTest(unittest.TestCase):
    def test_pairs_need_an_evening_and_the_next_morning_on_the_valley_tracks(self):
        passes = water.group_passes([item(stamp) for stamp in (
            "2026-12-18T01:58:12Z", "2026-12-18T01:58:37Z",  # evening, but no morning pass was published
            "2026-12-23T14:07:04Z", "2026-12-24T02:06:03Z", "2026-12-25T13:50:17Z",  # neighbouring tracks
            "2026-12-24T13:58:22Z", "2026-12-24T01:57:53Z")])
        self.assertEqual([len(entry["items"]) for entry in passes], [2, 1, 1])
        pairs = water.find_pairs(passes)
        self.assertEqual([(a["time"].day, b["time"].hour) for a, b in pairs], [(24, 13)])

    def test_baseline_leaves_out_the_storm_itself(self):
        end = datetime(2026, 12, 30, 1, 58, tzinfo=timezone.utc)
        passes = [{"track": "evening", "time": end - timedelta(days=days)} for days in (48, 36, 12, 6, 0)]
        kept = water.baseline_for((passes[-1], passes[-1]), passes)
        self.assertEqual([(end - entry["time"]).days for entry in kept], [36, 12])

    def test_water_needs_both_passes_and_a_real_patch(self):
        evening, morning, earlier = (np.zeros((40, 40), np.uint8) for _ in range(3))
        area = np.ones((40, 40), bool)
        area[:, 39] = False
        evening[2:12, 2:12] = morning[2:12, 2:12] = 1      # both passes: new
        evening[20:30, 2:12] = 1                           # evening only: dropped
        evening[20:30, 20:30] = morning[20:30, 20:30] = earlier[20:30, 20:30] = 1  # flagged weeks earlier too
        evening[2:4, 30:32] = morning[2:4, 30:32] = 1      # both, but under 10 acres
        evening[:, 39] = morning[:, 39] = 1                # outside the counties
        morning[35:, :] = 255                              # not imaged is not water
        new, before = water.classify(evening, morning, [earlier], area)
        self.assertEqual((new.sum(), before.sum()), (100, 100))
        self.assertTrue(new[2:12, 2:12].all() and before[20:30, 20:30].all())
        self.assertFalse((new & before).any())

    def test_cell_area_is_corrected_for_the_grid(self):
        self.assertAlmostEqual(water.CELL_ACRES, .3839, places=3)


if __name__ == "__main__":
    unittest.main()
