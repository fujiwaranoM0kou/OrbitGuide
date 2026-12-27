"""The bundled review must work without the manifest cache or network access."""

import json
import unittest
from copy import deepcopy
from unittest.mock import patch

from tools import objective_aliases as terms

ROUTES = json.loads((terms.DATA / "routes.json").read_bytes())
ENGLISH = json.loads((terms.DATA / "story-en.json").read_bytes())
DATA = json.loads(terms.OUTPUT.read_bytes())
ROWS = {r["step"]: r for r in DATA["steps"]}


class ObjectiveAliasesTest(unittest.TestCase):
    def test_offline_coverage(self):
        with patch.object(terms, "urlopen", side_effect=AssertionError):
            terms.check(DATA, ROUTES, ENGLISH)
        self.assertEqual(len(ROWS), 335)
        quests = [r for r in ROWS.values() if "questHash" in r]
        self.assertEqual(len({r["path"] for r in quests}), 8)
        self.assertEqual(len({r["questHash"] for r in quests}), 257)
        self.assertEqual(sum(len(r["objectiveHashes"]) for r in quests), 294)
        self.assertEqual(sum(r["status"] == "ambiguous" for r in quests), 57)

    def test_preserve_every_duplicate_in_both_languages(self):
        expected = {
            "q1826993016",
            "q2881823111",
            "q239128441",
            "q239128446",
            "q239128447",
            "q737156186",
        }
        for sid in expected:
            row = ROWS[sid]
            self.assertEqual(row["status"], "ambiguous")
            for alias in row["aliases"]:
                if alias["kind"] == "quest":
                    self.assertEqual(set(alias["conflicts"]), expected - {sid})
        self.assertEqual(ROWS["q1826993016"]["objectiveHashes"], [4246940117])
        self.assertEqual(ROWS["q2881823111"]["objectiveHashes"], [3701397076])

    def test_repeated_tower_quest_preserves_specific_progress(self):
        row = ROWS["q2721036673"]
        self.assertEqual(row["status"], "ambiguous")
        self.assertEqual(row["objectiveHashes"], [1752515698])
        self.assertEqual(
            {a["text"] for a in row["aliases"] if a["location"] == "progress"},
            {"与班西-44交谈", "Speak with Banshee-44"},
        )
        self.assertEqual(terms.normalize("班西—４４\n"), "班西44")
        self.assertNotEqual(terms.normalize("不去左边"), terms.normalize("去右边"))

    def test_multiplayer_has_no_implicit_hud_evidence(self):
        records = [r for r in ROWS.values() if r["step"].startswith("o")]
        self.assertEqual(len(records), 78)
        self.assertEqual(len({r["path"] for r in records}), 21)
        for row in records:
            self.assertEqual(row["status"], "manual")
            self.assertEqual({a["kind"] for a in row["aliases"]}, {"record"})
            self.assertEqual(
                {a["location"] for a in row["aliases"]}, {"chapter", "record"}
            )
        self.assertEqual(len(DATA["pending"]), 2)
        for item in DATA["pending"]:
            self.assertNotIn(
                item["text"], [a["text"] for a in ROWS[item["step"]]["aliases"]]
            )

    def test_reject_unreviewed_changes(self):
        for mutate in (
            lambda d: d["steps"].pop(),
            lambda d: d["steps"][0].update(questHash=123),
            lambda d: d["steps"][1]["aliases"][0].update(source="https://example.org/"),
            lambda d: d["steps"][-1]["aliases"][0].update(kind="screen"),
            lambda d: d["steps"][-1].update(status="unique"),
            lambda d: d["steps"][0]["aliases"][0].update(conflicts=["q1"]),
        ):
            changed = deepcopy(DATA)
            mutate(changed)
            with self.assertRaises(ValueError):
                terms.check(changed, ROUTES, ENGLISH)
