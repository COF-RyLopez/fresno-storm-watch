"""Verify PDF source identity, repeatability and bounded page rendering."""
import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("briefing_renderer", ROOT / "scripts" / "render-briefing.py")
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)

class BriefingRendererTests(unittest.TestCase):
    def test_wrong_revision_never_renders(self):
        with patch.object(renderer.pdfium, "PdfDocument") as load:
            with self.assertRaises(ValueError):
                renderer.render_pages(ROOT / "site/data/hanford-briefing-current.pdf", "0" * 64)
            load.assert_not_called()

    def test_real_public_pages_are_repeatable_and_version_addressed(self):
        pdf = ROOT / "site/data/hanford-briefing-current.pdf"
        revision = hashlib.sha256(pdf.read_bytes()).hexdigest()
        with tempfile.TemporaryDirectory() as temporary, patch.object(renderer, "DATA", Path(temporary)):
            first = renderer.render_pages(pdf, revision)
            files = [Path(temporary) / p["path"].removeprefix("./data/") for p in first]
            hashes = [hashlib.sha256(p.read_bytes()).hexdigest() for p in files]
            second = renderer.render_pages(pdf, revision)
            self.assertEqual(first, second)
            self.assertEqual(hashes, [hashlib.sha256(p.read_bytes()).hexdigest() for p in files])
            self.assertTrue(1 <= len(first) <= 40)
            self.assertTrue(all(revision in p["path"] and 1199 <= p["width"] <= 1201 for p in first))

    # Positions from the public briefing of December 30, 2026.
    TABLE = [("Wed,", 505, 744), ("Dec", 520, 744), ("30,", 535, 744), ("2026", 555, 744), ("6:44am", 535, 731), ("PST", 558, 731)] + [
        item for day, x in zip(("Wed 12/30", "Thu 12/31", "Fri 1/1", "Sat 1/2", "Sun 1/3"), (194, 253, 312, 371, 430))
        for item in ((day.split()[0], x - 10, 526), (day.split()[1], x + 8, 526))] + [
        ("San", 45, 499), ("Joaquin", 65, 499), ("Valley", 95, 499)] + [(f"({w})", x, 481) for w, x in zip(("Major", "Major", "Moderate", "Minor", "Minor"), (194, 253, 312, 371, 430))] + [
        ("Sierra", 50, 451), ("Nevada", 75, 451)] + [(f"({w})", x, 427) for w, x in zip(("Extreme", "Extreme", "Moderate", "Minor", "Minor"), (194, 253, 312, 371, 430))] + [
        ("Kern", 45, 401), ("County", 70, 401)] + [("(Moderate)", 194, 383), ("Extreme", 531, 361), ("Sierra", 50, 200), ("Nevada", 75, 200)]

    def test_risk_table_is_read_whole_or_not_at_all(self):
        risk = renderer.read_risk(self.TABLE)
        self.assertEqual((risk["issued"], risk["days"][0], risk["days"][-1]), ("2026-12-30T14:44:00Z", "2026-12-30", "2027-01-03"))
        self.assertEqual(risk["sierra"], ["Extreme", "Extreme", "Moderate", "Minor", "Minor"])
        self.assertEqual(risk["valley"], ["Major", "Major", "Moderate", "Minor", "Minor"])
        without = lambda *gone: [w for w in self.TABLE if w not in gone]
        self.assertIsNone(renderer.read_risk(without(("(Extreme)", 253, 427))), "a missing near day")
        self.assertIsNone(renderer.read_risk(without(("Kern", 45, 401))), "a missing row label")
        self.assertIsNone(renderer.read_risk(self.TABLE + [("(Minor)", 253, 430)]), "two levels in one cell")
        self.assertIsNone(renderer.read_risk([("1/7" if w == "12/31" else w, x, y) for w, x, y in self.TABLE]), "dates out of step")
        self.assertEqual(renderer.read_risk(without(("(Minor)", 430, 481)))["valley"][4], "Not rated")

    def test_older_layout_gives_no_rating(self):
        self.assertIsNone(renderer.risk_table(ROOT / "site/data/hanford-briefing-current.pdf"))

    def test_unbounded_page_rejected_before_pixel_allocation(self):
        class Page:
            def get_width(self): return 1
            def get_height(self): return 10000
            def render(self, **kwargs): raise AssertionError("Must reject before rendering")
            def close(self): pass
        class Document:
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def __len__(self): return 1
            def __getitem__(self, index): return Page()
        with tempfile.TemporaryDirectory() as temporary, patch.object(renderer, "DATA", Path(temporary)), patch.object(renderer.pdfium, "PdfDocument", return_value=Document()):
            path = Path(temporary) / "test.pdf"
            path.write_bytes(b"bounded test input")
            with self.assertRaisesRegex(ValueError, "aspect ratio"):
                renderer.render_pages(path, hashlib.sha256(path.read_bytes()).hexdigest())

if __name__ == "__main__":
    unittest.main()
