"""Offline checks for the burn scar rain comparison."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import runpy
import tempfile
from types import SimpleNamespace
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
burn = SimpleNamespace(**runpy.run_path(str(ROOT / "scripts" / "collect-burn-scars.py")))
NOW = datetime(2026, 12, 30, 6, 22, tzinfo=timezone.utc)
INDEX = """68:46379134:d=2026123004:WEASD:surface:3 hour fcst:
70:47210202:d=2026123004:SNOD:surface:3 hour fcst:
71:47679231:d=2026123004:TMP:2 m above ground:3 hour fcst:
84:64577799:d=2026123004:APCP:surface:0-3 hour acc fcst:
90:65715077:d=2026123004:APCP:surface:2-3 hour acc fcst:
91:66142047:d=2026123004:WEASD:surface:2-3 hour acc fcst:
92:66344903:d=2026123004:FROZR:surface:2-3 hour acc fcst:
"""  # from a NOAA index file


class BurnScarTests(unittest.TestCase):
    def test_only_the_single_hour_messages_are_picked(self):
        self.assertEqual(burn.spans(INDEX, 3), {"depth": (47210202, 47679230), "all": (65715077, 66142046), "snow": (66142047, 66344902)})
        with self.assertRaises(ValueError):
            burn.spans(INDEX, 2)

    def test_newest_run_wins_and_hours_have_no_gap(self):
        short, long = NOW.replace(hour=4, minute=0), NOW.replace(hour=0, minute=0)
        hours = burn.plan(NOW, short, long)
        self.assertEqual(hours[0], (NOW.replace(hour=7, minute=0), short, 3))
        self.assertEqual([run for _, run, _ in hours].count(short), 16)
        self.assertEqual(hours[-1], (long + timedelta(hours=48), long, 48))
        self.assertEqual(len(burn.plan(NOW, short, None)), 16)
        for runs in ((None, None), (None, NOW - timedelta(hours=60)), (NOW + timedelta(hours=3), None)):
            with self.assertRaises(ValueError):
                burn.plan(NOW, *runs)

    def test_a_drainage_counts_at_its_own_limit(self):
        ends = [NOW + timedelta(hours=h) for h in range(3)]
        rain = np.array([[.2, .2, .1], [.5, .9, .1], [.6, .1, .1]])
        result = burn.judge(np.array([.5, .9, 2.]), rain, np.zeros_like(rain), ends)
        self.assertEqual((result["reached"], result["worstHourEnd"], result["lastHourEnd"]), ([0, 1], burn.stamp(ends[1]), burn.stamp(ends[2])))
        dry = burn.judge(np.full(3, 5.), rain, rain, ends)
        self.assertEqual((dry["reached"], dry["firstHourEnd"], dry["worstHourEnd"]), ([], None, burn.stamp(ends[1])))
        self.assertEqual(dry["rainOnSnow"], {"share": .67, "most": 1.3})

    def test_radar_rain_is_read_at_each_drainage_or_left_out(self):
        scars = [{"drainages": [{"point": [-119.0, 37.0]}, {"point": [-118.9, 37.0]}]}]
        grid = {"width": 2, "height": 1, "x0": -119, "y0": 37, "dx": .1, "dy": -.1}
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            (folder / "latest.json").write_text(json.dumps({"grid": grid}))
            (folder / "total-24h.json").write_text(json.dumps({"valid": "2026-12-30T06:00:00Z", "hours": 24, "rain": [1, 2]}))
            self.assertEqual(burn.add_radar({"scars": [{}]}, scars, NOW, folder)["scars"][0]["radar"],
                             {"valid": "2026-12-30T06:00:00Z", "hours": 24, "typical": 1.5, "most": 2.0})
            for when, where in ((NOW + timedelta(hours=9), folder), (NOW, folder / "missing")):
                self.assertIsNone(burn.add_radar({"scars": [{}]}, scars, when, where)["scars"][0]["radar"])


if __name__ == "__main__":
    unittest.main()
