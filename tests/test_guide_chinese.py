"""Targeted discovery, review and health checks, isolated from local accounts."""

import json, threading, time
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from backend import guide_health as health
from backend.guide_store import Library, c
from backend.guide_weekly import Cycle
from backend.guide_agent import catalog


class ChineseSources(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.lib = Library(folder.name)

    def test_language_coverage_and_rotation(self):
        page = c.PAGES["avalon"]
        key = page["key"]
        self.assertNotIn(key, self.lib.gaps())
        self.assertIn(key, self.lib.gaps(chinese=True))
        runner = Cycle(self.lib.root)
        needs = set(self.lib.gaps(chinese=True)) - set(self.lib.gaps())
        self.assertTrue(set(runner.plan()) & needs)
        with patch.object(c, "collect", return_value=[]) as search:
            runner.scan_one(page)
            self.assertEqual(search.call_count, 1)
            self.assertEqual(search.call_args.args[2], "中文")
            self.assertTrue(
                any(s["text"] in search.call_args.args[-1] for s in page["steps"])
            )
            runner.scan_one(page)
            first = search.call_args_list[0].args[-1]
            second = search.call_args_list[1].args[-1]
            self.assertNotEqual(first, second)
            self.assertIn(page["steps"][1]["text"], second)
        self.assertEqual(runner.missing(key, "英文"), [])
        self.assertEqual(len(runner.missing(key, "中文")), len(page["steps"]))

    def test_review_visibility_and_withdrawal(self):
        page = c.PAGES["avalon"]
        key = page["key"]
        sid = page["steps"][0]["id"]
        work = catalog()[page["refs"][0]]
        work.update(
            issues=["待核对章节"],
            steps={sid: dict(url=work["url"], quote=work["title"], part=0)},
            possible={},
            quote=work["title"],
        )
        self.lib.insert(key, work)
        self.assertIn(sid, self.lib.gaps(chinese=True)[key]["steps"])
        self.lib.decide(key, work["id"], "approve")
        self.assertNotIn(sid, self.lib.gaps(chinese=True)[key]["steps"])
        self.assertIn(sid, self.lib.review_rows()[0]["cross"])
        self.lib.put(
            healthResults={work["id"]: dict(kind="missing", reason="HTTP 404")}
        )
        self.assertEqual(self.lib.review_rows()[0]["grade"], "C")
        self.assertTrue(self.lib.public())
        self.lib.decide(key, work["id"], "reject")
        self.assertIn(sid, self.lib.gaps(chinese=True)[key]["steps"])

    def test_chapter_uses_station_time(self):
        video = "BV1v44y1d7DX"
        info = dict(bvid=video, cid=100, duration=1900, pages=[dict(cid=100)])
        events = [
            dict(content="操作员增益", **{"from": t}) for t in (538, -1, 9001, 538, 20)
        ]
        body = dict(code=0, data=dict(view_points=events, cid=100))
        with patch.object(c.src, "request", return_value=json.dumps(body)) as get:
            points = c.chapter_times(info, None)
            self.assertEqual(points, [("T538", "操作员增益")])
            self.assertEqual(c.chapter_times(dict(info, cid=101), None), [])
            get.assert_called_once()
        p = c.PAGES["seraph-shield"]
        sid = p["steps"][3]["id"]
        doc = dict(catalog()["bv-" + video], passages=points)
        answer = {
            "choices": [
                {"message": {"content": json.dumps(dict(matches=[[0, 0], [0, 999]]))}}
            ]
        }
        with patch.object(c.src, "post", return_value=answer):
            good, pending = c.align(
                p,
                doc,
                {sid},
                dict(model="", key="", url=""),
                None,
                lambda _: None,
                lambda _: None,
            )
            self.assertEqual(good[sid]["url"], doc["url"] + "?t=538")
            self.assertFalse(pending)

    def test_extended_scope_explicit_and_bounded(self):
        manager = health.GuideHealth(self.lib.root)
        self.assertEqual(manager.rpc({"action": "state"})["total"], 0)
        with patch.object(c.src, "request") as get:
            total = manager.rpc({"action": "extended", "enabled": True})["total"]
            self.assertGreater(total, len(catalog()))
            manager._start(False)
            get.assert_not_called()
        with patch.object(health, "GAP", 0), patch.object(
            health, "check", return_value={"kind": "ok"}
        ):
            manager.rpc({"action": "schedule", "enabled": True})
            manager._start(False)
            manager._worker.join(5)
            state = manager.rpc({"action": "state"})
            self.assertEqual(state["fresh"], health.BATCH)
            self.assertLess(state["next"], time.time() + 3600)
            self.assertEqual(
                manager.rpc({"action": "extended", "enabled": False})["total"], 0
            )

    def test_anchors_only_checked_for_bundled_sites(self):
        entry = next(v for v in health.bundled().values() if v.get("anchors"))
        with patch.object(
            c.src,
            "request",
            return_value="<html><title>Article</title><body>Moved</body></html>",
        ) as get:
            result = health.check(
                dict(entry, url="https://example.org/"), threading.Event()
            )
            self.assertEqual(result["kind"], "unknown")
            get.assert_not_called()
            result = health.check(entry, threading.Event())
            self.assertEqual(result["kind"], "fragment")
            self.assertEqual(result["anchor"], 0)
            get.assert_called_once()
