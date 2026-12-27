"""Offline tests against temporary libraries and public data only."""

import gzip
import hashlib
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from backend.guide_schedule import Weekly
from backend.guide_weekly import Cycle
from backend.objective_review import audit, c


class ObjectiveTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.week = Weekly(self.root, True)
        self.lib = self.week.lib
        self.index = self.root / "objective-aliases.json"
        self.data = json.loads((c.DATA / self.index.name).read_bytes())
        self.write()
        self.enterContext(patch.object(c, "DATA", self.root))

    def write(self):
        self.index.write_text(json.dumps(self.data), encoding="utf8")

    def test_offline_diff_and_bad_index(self):
        baseline = self.week.rpc({"action": "auditObjectives"})["latest"]
        self.assertIsNone(baseline["previous"])
        self.assertEqual(baseline["total"], len(self.data["steps"]))
        self.assertGreater(baseline["chinese"], 0)
        self.assertIsNone(self.lib.get("enabled"))
        self.assertIsNone(self.lib.get("run"))
        self.data["steps"][0]["aliases"][0]["text"] = "测试变更"
        self.write()
        raw = self.index.read_bytes()
        report = audit(self.lib)
        self.assertEqual(len(report["changes"]), 1)
        self.assertIn("测试变更", report["changes"][0]["added"][0])
        self.assertEqual(report["previous"]["digest"], baseline["digest"])
        self.assertEqual(self.index.read_bytes(), raw)
        self.assertFalse(audit(self.lib)["changes"])
        self.index.write_bytes(b"{")
        self.assertIn("error", audit(self.lib))
        self.assertEqual(
            self.week.rpc({"action": "objectiveReport"})["lastChanges"], report
        )

    def test_incomplete_or_corrupt_index_preserves_review(self):
        self.assertEqual(audit(self.lib)["total"], 335)
        rows = self.data["steps"]
        rows[0]["aliases"][0]["text"] = "测试变更"
        self.write()
        self.assertTrue(audit(self.lib)["changes"])
        keys = ("objectiveBaseline", "objectiveReport", "objectiveLastChanges")
        saved = {key: self.lib.get(key) for key in keys}
        historical = c.PAGES["leviathan"]["steps"][0]["id"]
        for replacement in (
            [],
            [rows[1]],
            [dict(rows[0], step="unknown")],
            [dict(rows[0], path="leviathan", step=historical)],
            [dict(rows[0], aliases=[])],
            [dict(rows[0], objectiveHashes="invalid")],
        ):
            with self.subTest(replacement=replacement):
                self.data["steps"] = replacement + rows[1:]
                self.write()
                self.assertIn("error", audit(self.lib))
                self.assertEqual({key: self.lib.get(key) for key in keys}, saved)

    def test_origins_and_health(self):
        audit(self.lib)
        s = c.PAGES["new-light"]["steps"][0]
        work, part = s["clip"]
        self.lib.put(healthResults={work: {"kind": "missing", "reason": "HTTP 404"}})
        with patch.dict(s, clip=[work, part + 1]):
            result = audit(self.lib)
        key = "new-light/" + s["id"]
        self.assertIn("HTTP 404", result["warnings"][key][0])
        self.assertEqual(result["changes"][0]["id"], key)
        self.assertIn("P" + str(part + 1), result["changes"][0]["added"][0])

    def test_installed_cache_requires_matching_hash(self):
        snapshot = self.data["snapshot"]
        row = next(r for r in self.data["steps"] if r["path"] == "prophecy")
        number = row["objectiveHashes"][0]
        cache = self.root / "manifest" / "components"
        cache.mkdir(parents=True)
        raw = gzip.compress(
            json.dumps({str(number): {"progressDescription": "测试变化"}}).encode()
        )
        archive = cache / "zh-chs_Objective.json.gz"
        archive.write_bytes(raw)
        (cache / "zh-chs_Objective.json.meta").write_text(
            json.dumps(
                {
                    "path": f"/common/destiny2_content/json/zh-chs/DestinyObjectiveDefinition-{snapshot}.json",
                    "sha256": hashlib.sha256(raw).hexdigest(),
                }
            )
        )
        with patch(
            "backend.objective_review._open_installed",
            return_value={"snapshot": snapshot},
        ):
            result = audit(self.lib)
            self.assertTrue(result["cache"])
            self.assertIn("测试变化", str(result["warnings"]))
            archive.write_bytes(b"invalid")
            self.assertFalse(audit(self.lib)["cache"])

    def test_weekly_without_credentials(self):
        cycle = Cycle(self.root)
        cycle.config = {}
        self.assertTrue(cycle.run(force=True))
        run = self.lib.get("history")[0]
        self.assertTrue(run["objectives"]["baseline"])
        self.assertEqual((run["search"], run["models"]), (0, 0))
