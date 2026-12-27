"""HUD tests use a new empty store, no player profile, network or open UI."""

from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from backend.hud import HudLayer, SIZE, article_url, layout
from backend.hud_profiles import DOCKS, placements
from backend.personal import Personal, GUEST


class HudComponents(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Personal(Path(folder.name))
        self.desk = SimpleNamespace(store=self.store, owner=GUEST, data={"keys": {}})
        self.layer = HudLayer(self.desk)
        self.key = "salvations-edge"
        self.point = self.key + "/stage"
        self.layer.content = dict(key=self.key, point=self.point, index=3)

    def assign(self, key, value, owner=GUEST):
        return self.layer.configure(
            dict(op="duty", owner=owner, route=key, value=value)
        )

    def test_per_user_duties(self):
        self.assertIn("error", self.assign(self.key, "test", "stale-session"))
        self.assertIn("error", self.assign(self.key, "x" * 61))
        self.assign(self.key, "A")
        self.assign(self.point, "B")
        self.assertEqual(self.layer._snapshot("tactic")["duty"], "B")
        self.assertEqual(self.store.settings(GUEST)["hudDuties"][self.key], "A")
        self.assertNotIn("hudDuties", self.store.settings("other"))
        self.assign(self.point, "")
        self.assertEqual(self.layer._assignment(), "A")
        self.layer.content = dict(key="another")
        self.assertEqual(self.layer._assignment(), "")

    def test_dock_and_disable(self):
        p = self.layer.configure
        p(dict(op="binding", route=self.key, preset="raid"))
        self.assertTrue(self.layer.boxes["tactic"]["enabled"])
        self.layer.boxes["tactic"].update(x=145, y=20, scale=110)
        settings = p(dict(op="arrange", preset="raid", dock="left"))
        self.assertFalse(settings["custom"]["raid"])
        self.assertEqual(self.layer.boxes["tactic"]["scale"], 110)
        self.assertEqual(self.layer.profiles.docks["default"], "right")
        self.assertEqual(
            self.store.settings(GUEST)["hudLayout"]["docks"]["raid"], "left"
        )
        p(dict(op="component", kind="route", preset="raid", enabled=False))
        self.assertIn(
            "error", p(dict(op="component", kind="step", preset="raid", enabled=False))
        )
        self.assertFalse(self.layer.boxes["route"]["enabled"])
        self.assertTrue(self.layer.boxes["step"]["enabled"])
        self.assertTrue(self.layer.profiles.boxes["default"]["route"]["enabled"])

    def test_dpi_and_offset(self):
        for factor in [1, 1.25, 1.5]:
            for dock in DOCKS:
                placements4 = placements(
                    (-1920, 0, 0, 1080), factor, SIZE, layout(None), dock, True
                )
                for name, (x, y, w, h) in placements4.items():
                    self.assertGreaterEqual(x, -1920)
                    self.assertLessEqual(x + w, 0)
                    self.assertGreaterEqual(y, 0)
                    self.assertLessEqual(y + h, 1080)
                    for key, (x2, y2, w2, h2) in placements4.items():
                        if key != name:
                            self.assertTrue(
                                x + w <= x2
                                or x2 + w2 <= x
                                or y + h <= y2
                                or y2 + h2 <= y
                            )

    def test_source_is_scoped_to_this_step_and_edit(self):
        url = "https://atlas.ryndi.dev/activity/salvations-edge#enc-verity"
        arg = dict(point=self.point, url=url)
        c = self.layer.content
        c["links"] = [dict(url=url)]
        self.assertIsNone(article_url(c, dict(point=self.key, url=url)))
        self.assertIsNone(article_url(c, dict(point=self.point, url=url + "2")))
        for b in [
            "http://invalid",
            "javascript:alert()",
            "https://a:b@invalid.org",
            "https://x:1/x",
        ]:
            self.assertIsNone(
                article_url(
                    dict(**{**c, "links": [dict(url=b)]}), dict(point=self.point, url=b)
                )
            )
        with patch("backend.hud.webbrowser.open", return_value=True) as browser:
            self.assertFalse(self.layer.control("source", "tactic", arg))
            self.layer.visible = True
            self.assertFalse(self.layer.control("source", "tactic", arg))
            self.layer.edit = True
            self.assertTrue(self.layer.control("source", "tactic", arg))
            browser.assert_called_once_with(url)
