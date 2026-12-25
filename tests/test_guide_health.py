"""Temporary library and real local catalogue metadata. All public requests stubbed."""

from datetime import date, timedelta
from tempfile import TemporaryDirectory
import threading
import time
import unittest
from unittest.mock import patch

from backend import guide_health as health
from backend.guide_agent import catalog


class GuideHealthTests(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.manager = health.GuideHealth(work.name)
        self.lib = self.manager.lib
        self.source = list(catalog().values())[:16]
        pacer = patch.object(health, "GAP", 0)
        pacer.start()
        self.addCleanup(pacer.stop)

    def add(self, index=0, key="new-light", issues=None):
        row = dict(self.source[index], steps={}, possible={}, issues=issues or [])
        self.lib.insert(key, row)
        return row

    def run_batch(self):
        self.manager.rpc({"action": "run"})
        self.manager._worker.join(3)
        self.assertFalse(self.manager._worker.is_alive())
        return self.manager.rpc({"action": "state"})

    def test_restricted_does_not_remove_or_guess(self):
        self.add()
        self.add(key="shadowkeep")
        self.add(1, issues=["待确认"])
        rejected = self.add(2)
        self.lib.decide("new-light", rejected["id"], "reject")
        before = self.lib.rows()
        with patch.object(
            health.c.src, "request", side_effect=health.c.src.Problem("HTTP 403")
        ) as request:
            snapshot = self.run_batch()
            self.assertEqual(request.call_count, 1)
            self.assertEqual(request.call_args.args[0], self.source[0]["url"])
            self.assertNotIn("secret", request.call_args.kwargs)
            self.assertEqual(snapshot["checked"], 1)
            self.assertEqual(snapshot["total"], 1)
            warning = snapshot["warnings"][0]
            self.assertEqual(warning["kind"], "restricted")
            self.assertEqual(len(warning["routes"]), 2)
            self.assertNotIn("version", warning)
            self.assertNotIn("失效", warning["reason"])
            self.assertEqual(self.lib.rows(), before)

    def test_link_statuses(self):
        for code, expected in [
            (404, "missing"),
            (410, "missing"),
            (301, "redirect"),
            (451, "restricted"),
            (503, "unknown"),
            (429, "limited"),
        ]:
            with self.subTest(code=code), patch.object(
                health.c, "read", side_effect=health.c.src.Problem("HTTP " + str(code))
            ):
                self.assertEqual(
                    health.check(self.source[0], threading.Event())["kind"], expected
                )
        with patch.object(health.c, "read") as read:
            result = health.check(
                dict(self.source[0], url="https://example.com/"), threading.Event()
            )
            self.assertEqual(result["kind"], "unknown")
            read.assert_not_called()

    def test_change_and_version_evidence(self):
        article = self.source[0]
        old = (date.today() - timedelta(days=181)).isoformat()
        current = dict(article, title="命运2 · S20 新手流程")
        with patch.object(health.c, "read", return_value=current):
            changed = health.check(article, threading.Event())
            self.assertEqual(changed["kind"], "renamed")
            self.assertEqual(changed["current"], current["title"])
            self.assertIn("S20", changed["version"])
        self.assertFalse(health._version_check("普通剧情攻略", old))
        self.assertFalse(health._version_check("泰坦配装", date.today().isoformat()))
        self.assertIn("180", health._version_check("泰坦配装", old))
        self.assertIn(
            "Season 20", health._version_check("Destiny 2 Season 20 Walkthrough", old)
        )

    def test_rate_limit_stops_batch(self):
        for i in range(5):
            self.add(i)
        with patch.object(
            health.c, "read", side_effect=health.c.src.Problem("HTTP 429")
        ) as read:
            snap = self.run_batch()
            self.assertEqual(read.call_count, 1)
            self.assertEqual(snap["run"]["status"], "limited")
            self.manager.rpc({"action": "run"})
            self.assertEqual(read.call_count, 1)

    def test_weekly_opt_in_and_rotation(self):
        rows = [self.add(i) for i in range(14)]
        now = int(time.time())
        with patch.object(
            health.c, "read", side_effect=health.c.src.Problem("HTTP 404")
        ) as read:
            self.manager._start(False)
            read.assert_not_called()
            self.manager.rpc({"action": "schedule", "enabled": True})
            self.manager._start(False)
            self.manager._worker.join(3)
            snap = self.manager.rpc({"action": "state"})
            self.assertEqual(read.call_count, health.BATCH)
            self.assertTrue(snap["enabled"])
            self.assertGreaterEqual(snap["next"], now + health.WEEK)
            self.manager._start(False)
            self.assertEqual(read.call_count, health.BATCH)
            with patch.object(time, "time", return_value=now + health.COOLDOWN + 3):
                snap = self.run_batch()
            self.assertEqual(snap["checked"], len(rows))
            self.assertEqual(read.call_count, len(rows))
            self.assertEqual(
                len({args.args[0]["id"] for args in read.call_args_list}), len(rows)
            )
            stamps = [r["checked"] for r in snap["warnings"]]
            self.assertEqual(stamps, sorted(stamps, reverse=True))
            self.assertGreater(stamps[0], stamps[-1])
            self.lib.decide("new-light", rows[0]["id"], "reject")
            self.assertEqual(
                self.manager.rpc({"action": "state"})["total"], len(rows) - 1
            )

    def test_cancel_does_not_create_alert(self):
        def stop(work, cancel):
            cancel.set()
            raise health.c.src.Problem("已停止")

        self.add()
        with patch.object(health.c, "read", side_effect=stop):
            state = self.run_batch()
        self.assertEqual(state["run"]["status"], "stopped")
        self.assertFalse(state["warnings"])
        self.assertFalse(state["checked"])

    def test_recovery_clears_old_warning(self):
        work = self.add()
        self.lib.put(healthResults={work["id"]: dict(kind="missing", checked=3)})
        with patch.object(health.c, "read", return_value=work):
            snapshot = self.run_batch()
        self.assertEqual(snapshot["run"]["status"], "complete")
        self.assertEqual(snapshot["checked"], 1)
        self.assertEqual(snapshot["warnings"], [])
        self.assertEqual(self.lib.rows()[0]["state"], "auto")
