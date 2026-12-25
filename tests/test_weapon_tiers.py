from unittest import TestCase
from unittest.mock import patch
from backend.profile_data import _item, definitions
from backend import wishlist
from backend.hud import layout
from tests.test_vault import FUSION, PARTS


class WeaponTiers(TestCase):
    def row(self, tier):
        return _item(
            {"itemHash": FUSION, "itemInstanceId": "1"},
            {"instances": {"data": {"1": {"gearTier": tier}}}},
            "",
            "仓库",
        )

    def test_nullable_instance_tier(self):
        for tier in range(6):
            row = self.row(tier)
            self.assertEqual(row["gearTier"], tier)
            self.assertEqual(row["tier"], "传说")
        for value in [None, False, -1, 6, "5", 0.5]:
            self.assertNotIn("gearTier", self.row(value))

    def test_alternatives_independent_of_ratings(self):
        item = self.row(4)
        p = {"items": [item]}
        slots = [{"plugHash": h} for h in PARTS]
        alternate = {"canInsert": True, "enabled": True, "plugItemHash": 2037312142}
        comp = {
            "sockets": {"data": {"1": {"sockets": slots}}},
            "reusablePlugs": {"data": {"1": {"plugs": {"3": [alternate, alternate]}}}},
        }
        with patch.object(wishlist, "index", side_effect=OSError()):
            wishlist.rate_inventory(p, comp, definitions()["items"])
        self.assertNotIn("roll", item)
        self.assertEqual(item["gearTier"], 4)
        self.assertEqual(
            [v["active"] for v in item["socketColumns"][3]["plugs"]], [True, False]
        )
        self.assertEqual([len(c["plugs"]) for c in item["socketColumns"]], [1, 1, 1, 2])

    def test_layout_validation(self):
        self.assertEqual(layout(None)["step"]["scale"], 100)
        saved = layout(
            {
                "step": {"x": -240, "scale": 999, "alpha": 0, "enabled": False},
                "route": {"scale": -10, "enabled": False},
            }
        )
        self.assertTrue(saved["step"]["enabled"])
        self.assertEqual(saved["step"]["alpha"], 40)
        self.assertEqual(saved["step"]["scale"], 145)
        self.assertEqual(saved["step"]["x"], -240)
        self.assertEqual(saved["route"]["scale"], 75)
        self.assertEqual(layout(saved), saved)
