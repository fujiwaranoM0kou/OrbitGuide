"""Check references, chapter mapping, and unambiguous search scopes on the shipped data."""

import json
from pathlib import Path
import unittest

from backend.guide_agent import catalog, get_plan, Problem
from backend.guide_topics import ROUTE_TASKS, WORD, relevant, evidence

ROOT = Path(__file__).resolve().parents[1]
DATA = json.loads((ROOT / "src/data/routes.json").read_bytes())
PATHS = {p["key"]: p for p in DATA["paths"]}


class RouteTests(unittest.TestCase):
    def test_references(self):
        works = catalog()
        self.assertEqual(len(DATA["paths"]), len(PATHS))
        self.assertEqual(set(ROUTE_TASKS), {"path-" + k for k in PATHS})
        for k, p in PATHS.items():
            with self.subTest(activity=k):
                if p.get("parent"):
                    self.assertIn(p["parent"], PATHS)
                if p.get("art"):
                    f = ROOT / "public/activities" / Path(p["art"]).name
                    self.assertTrue(f.read_bytes().startswith(b"\xff\xd8"))
                self.assertTrue(p["refs"] or p["steps"] or p.get("description"))
                for ref in p["refs"]:
                    self.assertIn(ref, works)
                if p["category"] in ("突袭", "地牢", "解谜"):
                    self.assertTrue(p["refs"])
                self.assertEqual(len({s["id"] for s in p["steps"]}), len(p["steps"]))
                for s in p["steps"]:
                    self.assertTrue(s["text"].strip())
                    if "clip" in s:
                        ref, index = s["clip"]
                        self.assertIn(ref, p["refs"])
                        self.assertGreater(index, 0)
                        self.assertTrue(DATA["chapters"][ref][index - 1].strip())

    def test_story_and_encounters(self):
        self.assertEqual(
            sum(
                len(p["steps"])
                for p in PATHS.values()
                if p["category"] == "主线" and not p.get("old")
            ),
            257,
        )
        self.assertEqual(
            PATHS["witch-ritual"]["steps"][7]["clip"], ["bv-BV1GZ4y1B7Ef", 12]
        )
        self.assertIn("真理", PATHS["salvations-edge"]["steps"][3]["text"])
        self.assertEqual(
            PATHS["salvations-edge"]["steps"][3]["clip"], ["bv-BV1pZ421M7ps", 7]
        )
        self.assertNotIn("clip", PATHS["last-wish"]["steps"][4])
        live = [h for p in PATHS.values() if not p.get("old") for h in p["hashes"]]
        self.assertEqual(len(live), len(set(live)))

    def test_discovery_requires_activity_and_puzzle(self):
        for k, t in ROUTE_TASKS.items():
            self.assertEqual(get_plan({"topics": [k]}), [t])
            self.assertTrue(all(term in WORD for term in t[5].split()))
        with self.assertRaises(Problem):
            get_plan({"topics": ["path-labyrinth", "doctrine"]})
        with self.assertRaises(Problem):
            get_plan({"topics": ["path-"]})
        works = catalog()
        task = ROUTE_TASKS["path-labyrinth"]
        self.assertTrue(relevant(task, evidence(works["bv-BV1tYAkewEEw"], task)))
        self.assertFalse(relevant(task, evidence(works["bv-BV1RJ411V71e"], task)))
        self.assertFalse(relevant(task, evidence(works["bv-BV1TLq4BmEdF"], task)))
