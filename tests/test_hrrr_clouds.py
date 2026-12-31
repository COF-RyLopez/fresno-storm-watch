"""Offline checks for the HRRR cloud, rain and snow volume."""
import runpy
from pathlib import Path
import unittest
from types import SimpleNamespace

import numpy as np

collector = SimpleNamespace(**runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts"/"collect-hrrr-clouds.py")))
LEVELS = list(collector.LEVEL_NAMES)


def column(ground=100., **water):
    """One model column: levels 8 m above ground, then every 100 m to 3 km, then every 1 km."""
    above = [8.] + [100.*i for i in range(1, 31)] + [3000. + 1500.*i for i in range(1, 10)]
    fields = {("HGT", "surface"): np.full((1, 1), ground)}
    for index, level in enumerate(LEVELS):
        fields["HGT", level] = np.full((1, 1), ground + above[index])
        for name in collector.WATER:
            fields[name, level] = np.full((1, 1), water.get(name, lambda z: 0.)(above[index]))
    return fields


def mass(packed):
    return np.expm1(packed/20)/1e4


class CloudVolumeTests(unittest.TestCase):
    def test_shallow_valley_fog_reaches_the_ground_and_clears_above(self):
        cloud, rain, snow = collector.water_volumes(column(CLMR=lambda z: 3e-4 if z <= 200 else 0))[:, :, 0, 0]
        z = collector.CENTERS
        np.testing.assert_allclose(mass(cloud[z < 300]), .3*1.2, rtol=.1)
        self.assertFalse(cloud[z > 420].any())
        self.assertFalse(rain.any() or snow.any())

    def test_rain_and_snow_stay_separate_and_cloud_ice_is_weighted(self):
        fields = column(RWMR=lambda z: 1e-3 if z < 1500 else 0, SNMR=lambda z: 5e-4 if z >= 1500 else 0,
                        GRLE=lambda z: 5e-4 if z >= 1500 else 0, CIMIXR=lambda z: 1e-4 if z > 5000 else 0)
        cloud, rain, snow = collector.water_volumes(fields)[:, :, 0, 0]
        low, high = np.searchsorted(collector.CENTERS, [800, 2500])
        self.assertGreater(rain[low], 0); self.assertEqual(snow[low], 0)
        self.assertEqual(rain[high], 0); self.assertGreater(snow[high], 0)
        top = np.searchsorted(collector.CENTERS, 9000)
        np.testing.assert_allclose(mass(cloud[top]), .23*.1*collector.air_density(np.array(9000.)), rtol=.1)

    def test_nothing_is_drawn_above_the_top_level_and_bad_fields_are_rejected(self):
        fields = column(CLMR=lambda z: 1e-3)
        cells = collector.water_volumes(fields)
        self.assertTrue(cells[0, collector.CENTERS < 16_000].all())
        fields["HGT", LEVELS[-1]] = np.full((1, 1), 15_000.)
        fields["HGT", LEVELS[-2]] = np.full((1, 1), 14_000.)
        self.assertFalse(collector.water_volumes(fields)[0, collector.CENTERS > 15_000].any())
        fields["CLMR", LEVELS[3]] = np.full((1, 1), np.nan)
        with self.assertRaises(ValueError):
            collector.water_volumes(fields)
        with self.assertRaises(ValueError):
            collector.water_volumes(column() | {("HGT", LEVELS[5]): np.zeros((1, 1))})

    def test_sky_shares_count_only_county_cells_and_separate_fog_from_cloud(self):
        def sky(**water):
            return collector.sky_summary(column(**water), np.ones((1, 1), dtype=bool))
        self.assertEqual(sky(), {"cloud": 0, "fog": 0})
        self.assertEqual(sky(CLMR=lambda z: 3e-4 if z <= 200 else 0), {"cloud": 1, "fog": 1})
        self.assertEqual(sky(CLMR=lambda z: 3e-4 if 1000 <= z <= 1500 else 0), {"cloud": 1, "fog": 0})
        self.assertEqual(sky(RWMR=lambda z: 1e-3), {"cloud": 0, "fog": 0})
        two = {key: np.repeat(value, 2, axis=1) for key, value in column(CLMR=lambda z: 3e-4).items()}
        for level in LEVELS:
            two["CLMR", level] = two["CLMR", level] * np.array([[1, 0]])
        self.assertEqual(collector.sky_summary(two, np.array([[False, True]]))["cloud"], 0)

    def test_county_mask_follows_the_outline(self):
        _, grid = collector.region_grid()
        inside = collector.county_mask(grid)
        def at(lon, lat):
            x, y = np.radians(lon) * collector.RADIUS, collector.RADIUS * np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))
            return inside.flat[np.argmin((grid[0] - x) ** 2 + (grid[1] - y) ** 2)]
        self.assertTrue(at(-119.79, 36.74))   # Fresno
        self.assertFalse(at(-119.29, 36.33))  # Visalia
        self.assertFalse(at(-120.48, 37.30))  # Merced

    def test_wide_grid_surrounds_the_county_box_and_averages_model_points(self):
        near, _ = collector.region_grid()
        far, grid = collector.region_grid(collector.WIDE_BOUNDS, collector.WIDE_SAMPLES)
        self.assertTrue(far[0] < near[0] and far[1] < near[1] and far[2] > near[2] and far[3] > near[3])
        self.assertEqual(collector.block_mean(grid[0]).shape, tuple(collector.SHAPE[1:]))
        np.testing.assert_allclose(collector.block_mean(np.arange(16.).reshape(4, 4), 2), [[2.5, 4.5], [10.5, 12.5]])

    def test_packing_is_undone_by_summing_layers(self):
        cells = np.random.default_rng(1).integers(0, 253, (3, 100, 4, 5), dtype="uint8")
        packed = np.frombuffer(collector.pack(cells), "uint8").reshape(cells.shape)
        np.testing.assert_array_equal(np.cumsum(packed, axis=1, dtype="uint8"), cells)

    def test_sampler_is_bilinear_on_the_model_grid(self):
        crs = "+proj=lcc +lat_1=38.5 +lat_2=38.5 +lat_0=38.5 +lon_0=-97.5 +a=6371229 +b=6371229 +units=m"
        x, y = np.arange(-2.7e6, 2.7e6, 3000.), np.arange(-1.6e6, 1.6e6, 3000.)
        _, grid = collector.region_grid()
        sample = collector.Sampler(SimpleNamespace(proj=crs, xy=lambda: (x, y)), grid)
        tx, ty = collector.Transformer.from_crs(3857, crs, always_xy=True).transform(*grid)
        plane = x[None, :]*2 + y[:, None]*3
        np.testing.assert_allclose(sample(plane), 2*tx + 3*ty, rtol=1e-9)


if __name__ == "__main__":
    unittest.main()
