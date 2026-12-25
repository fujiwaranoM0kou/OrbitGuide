import base64
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from backend.clarity import lookup, read_perk
from backend.hud_profiles import Diagrams, Profiles
from backend.hud import layout

ROOT = Path(__file__).resolve().parents[1]


def data(name):
    return json.loads((ROOT / "src/data" / (name + ".json")).read_bytes())


class FieldData(TestCase):
    def test_encounters_use_actual_item_ids(self):
        table = data("field")
        atlas = {v["id"]: v for v in data("atlas")}
        paths = {p["key"]: p for p in data("routes")["paths"]}
        editions = data("perk-pools")["items"]
        self.assertGreaterEqual(len(table["drops"]), 18)
        for key, groups in table["drops"].items():
            self.assertIn(key, paths)
            for group in groups:
                self.assertTrue(group["items"])
                for item in group["items"]:
                    if not item["link"]:
                        continue
                    target = item["link"]
                    self.assertIn(target, atlas)
                    self.assertIn(
                        item["hash"],
                        {
                            int(target[2:]),
                            *(v["hash"] for v in editions.get(target, [])),
                        },
                    )
        self.assertEqual(
            [g[1] for g in table["catalyst"]["2907129557"]["goals"]], [500, 100]
        )
        self.assertEqual(table["patterns"]["3281285075"]["count"], 5)

    def test_clarity_reference_validates_response_and_lookup(self):
        sample = {
            "format": 2,
            "shape": "lines",
            "perks": {"1": {"name": "A", "description": 0}},
            "descriptions": [{"en": [{"parts": [{"text": "2x"}, {"symbol": "arc"}]}]}],
        }
        self.assertEqual(lookup(sample, 1)["lines"], ["2x[arc]"])
        self.assertTrue(lookup(sample, 2)["absent"])
        self.assertRaises(ValueError, lookup, {}, 1)
        with patch("backend.clarity.requests.get") as get:
            self.assertTrue(read_perk("url")["absent"])
            get.assert_not_called()


class HudPresets(TestCase):
    def test_preserves_pre_3_layout_and_bindings(self):
        old = layout({"route": {"scale": 125}, "step": {"x": -444}})
        new = Profiles(old, layout)
        new.main = "compact"
        new.routes["last-wish"] = "raid"
        restored = Profiles(json.loads(json.dumps(new.data())), layout)
        self.assertEqual(restored.boxes["default"], old)
        self.assertFalse(restored.boxes[restored.choose(None)]["route"]["enabled"])
        self.assertTrue(
            restored.boxes[restored.choose("last-wish")]["diagram"]["enabled"]
        )

    def test_attachments_are_local_and_scoped(self):
        with TemporaryDirectory() as root:
            store = Diagrams(root)
            image = (
                "data:image/jpeg;base64,"
                + base64.b64encode(
                    (ROOT / "public/art/story.jpg").read_bytes()
                ).decode()
            )
            store.update("a", "last-wish/s1", image)
            self.assertEqual(store.read("a", "last-wish/s1"), image)
            self.assertIsNone(store.read("b", "last-wish/s1"))
            self.assertIsNone(store.read("a", "last-wish/s2"))
            self.assertRaises(
                ValueError, store.update, "a", "last-wish", "data:text/html;base64,YQ=="
            )
            self.assertRaises(
                ValueError, store.update, "a", "last-wish", "data:image/png;base64,YQ=="
            )
            store.update("a", "last-wish/s1", None)
            self.assertIsNone(store.read("a", "last-wish/s1"))
