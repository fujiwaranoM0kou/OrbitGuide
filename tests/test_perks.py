import json
from pathlib import Path
import unittest

from backend.profile_data import definitions, VAULT
from tools.perk_data import SPIRITS, verify_pools

DATA = Path(__file__).resolve().parents[1] / "src/data"


class PerkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = json.loads((DATA / "atlas.json").read_bytes())
        cls.db = json.loads((DATA / "perk-pools.json").read_bytes())

    def groups(self, h, tab, index=0):
        version = self.db["items"][f"a-{h}"][index]
        return [
            g for i in version["groups"] if (g := self.db["groups"][i])["tab"] == tab
        ]

    def names(self, group, kind="base"):
        return [self.db["plugs"][str(h)]["name"] for h in group.get(kind, [])]

    def test_links(self):
        verify_pools(self.rows, self.db)
        self.assertTrue(all(v["text"] for v in self.db["plugs"].values()))
        for row in self.rows:
            if row["category"] == "武器":
                self.assertTrue(self.db["items"][row["id"]][0]["groups"])
        self.assertGreater(definitions()["bucketCounts"][str(VAULT)], 0)

    def test_inventory_versions(self):
        editions = {
            key: {v["hash"] for v in values} for key, values in self.db["items"].items()
        }
        for h, row in definitions()["items"].items():
            if row[7] in editions:
                self.assertIn(int(h), editions[row[7]])

    def test_fatebringer_reissues(self):
        a, b = self.groups(4184168210, "特性")
        self.assertIn("动能震颤", self.names(a))
        self.assertIn("萤火虫", self.names(b))
        self.assertIn("高爆载荷", self.names(a, "enhanced"))
        self.assertFalse(set(a["base"]) & set(a["enhanced"]))
        old = self.groups(4184168210, "特性", 1)
        self.assertNotIn("动能震颤", self.names(old[0]))
        self.assertIn("杀戮弹匣", self.names(old[1]))
        self.assertEqual(1, self.names(old[0]).count("高爆载荷"))
        self.assertEqual("固定", self.groups(2907129557, "特性")[0]["mode"])

    def test_armor(self):
        for h in SPIRITS:
            left, right = self.groups(h, "异域特性")
            self.assertEqual((8, 8), (len(left["base"]), len(right["base"])))
            self.assertFalse(set(left["base"]) & set(right["base"]))
        self.assertIn("卡利班之灵", self.names(self.groups(2809120022, "异域特性")[0]))
        self.assertIn(
            "阿尔法·鲁皮之灵", self.names(self.groups(266021826, "异域特性")[1])
        )
        self.assertIn("神化之灵", self.names(self.groups(2273643087, "异域特性")[0]))
        self.assertIn("鹰眼骇客", self.names(self.groups(3960926756, "护甲特性")[0]))
        self.assertIn("掷雷手", self.names(self.groups(3960926756, "护甲原型")[0]))
        self.assertTrue(self.groups(3960926756, "模组"))
