"""Exercise the real catalogue in a temporary library. No network, keys or player profiles."""

import unittest
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from backend.guide_store import ALL, Library
from backend.guide_agent import catalog
from backend.guide_schedule import monday, Weekly
from backend.guide_weekly import Cycle, Limit, exclusive
from backend import guide_collect as c


class WeeklyTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.lib = Library(self.root)

    def test_schedule(self):
        self.assertEqual(monday(datetime(2026, 12, 21, 19)), datetime(2026, 12, 21, 20))
        self.assertEqual(monday(datetime(2026, 12, 21, 20)), datetime(2026, 12, 28, 20))
        self.assertEqual(monday(datetime(2026, 12, 27)), datetime(2026, 12, 28, 20))

    def test_no_unintended_run(self):
        self.assertFalse(Cycle(self.root).run())
        self.lib.put(enabled=True, next=int(time.time()) + 86400)
        self.assertFalse(Cycle(self.root).run())
        with exclusive(self.root) as locked:
            self.assertTrue(locked)
            self.assertFalse(Cycle(self.root).run(force=True))
        self.assertIsNone(self.lib.get("run"))
        self.lib.put(next=0)
        self.assertTrue(Cycle(self.root).run())
        state = Weekly(self.root, True).rpc(dict(action="state"))
        self.assertEqual(
            (state["run"]["status"], state["run"]["search"], state["run"]["models"]),
            ("error", 0, 0),
        )
        self.assertGreater(state["next"], time.time())

    def test_limits_rotation(self):
        runner = Cycle(self.root)
        plan = runner.plan()
        self.assertEqual(len(set(plan)), 20)
        self.assertEqual(sum(k.startswith("topic-") for k in plan), 5)
        self.assertEqual(sum(k in self.lib.gaps() for k in plan), 10)
        self.lib.visit(plan[0])
        updated = runner.plan()
        # A short bucket can fit entirely in one week. Rotate within it, too.
        self.assertEqual(updated[0], plan[1])
        if len(self.lib.gaps()) > 10:
            self.assertNotIn(plan[0], updated)
        else:
            self.assertEqual([k for k in updated if k in self.lib.gaps()][-1], plan[0])
        self.lib.visit(plan[2])
        self.assertNotIn(plan[2], runner.plan())
        for kind in ["models", "search"]:
            runner.stats[kind] = runner.caps[kind]
            with self.assertRaises(Limit):
                runner.charge(kind)
        for p in ALL.values():
            for lang in ("中文", "英文"):
                if not p.get("general"):
                    self.assertTrue(c.query_text(p, lang))
                c.valid(p, p["name"])

    def test_review_steps(self):
        key = "new-light"
        page = ALL[key]
        work = catalog()["bv-BV1154y1s7JL"]
        sid = page["steps"][0]["id"]
        point = dict(url=work["url"] + "?p=1", part=1, quote=page["name"])
        work.update(
            steps={}, possible={sid: point}, issues=["需核对新旧版本的任务顺序"]
        )
        self.assertEqual(self.lib.insert(key, work), "review")
        self.assertIsNone(self.lib.insert(key, work))
        self.assertFalse(self.lib.public())
        self.lib.decide(key, work["id"], "approve")
        self.assertEqual(self.lib.public()[0]["pointers"], {})
        self.lib.decide(key, work["id"], "approve", sid)
        self.assertEqual(self.lib.public()[0]["pointers"][key + "/" + sid], point)
        self.lib.decide(key, work["id"], "unpin", sid)
        self.lib.decide(key, work["id"], "dismiss", sid)
        self.assertEqual(self.lib.rows()[0]["possible"], {})
        self.lib.decide(key, work["id"], "reject")
        self.assertFalse(self.lib.public())
        self.lib.decide(key, work["id"], "restore")
        self.assertEqual(self.lib.rows()[0]["state"], "review")

    def test_step_index(self):
        for p in c.PAGES.values():
            if p["category"] == "主线":
                for s in p["steps"]:
                    if s["id"].startswith(("q", "a")):
                        self.assertTrue(c.EN.get(s["id"]), s)
        p = ALL["curse"]
        steps = {s["id"] for s in p["steps"]}
        r = dict(
            lang="英文",
            url="https://www.shacknews.com/",
            site="shacknews.com",
            title=p["english"],
            passages=[("h3", c.EN[s]) for s in steps],
        )
        self.assertEqual(set(c.align(p, r, steps, None, None, None, None)[0]), steps)
        r.update(passages=[])
        self.assertEqual(c.align(p, r, steps, None, None, None, None), ({}, {}))

    def test_video_step_proof(self):
        p = ALL["new-light"]
        r = c.canonical("https://www.youtube.com/watch?v=nwVTNFalPDQ")
        r["title"] = (
            "Sync With Shaw's Ship Near His Camp 5 of 21 A Guardian Rises Quest Destiny 2"
        )
        self.assertEqual(c.video_step(p, r), p["steps"][4]["id"])
        self.assertFalse(c.video_step(ALL["final-shape"], r))
        r = c.canonical("https://www.bilibili.com/video/BV12Z42127oD/")
        r["passages"] = [["P3", "守护者的诞生7-8（冷启动）"]]
        sid = p["steps"][6]["id"]
        self.assertEqual(c.part_ranges(p, r, {sid})[sid]["part"], 3)
        self.assertEqual(c.part_ranges(p, r, set()), {})
        self.assertEqual(p["steps"][14]["objective"], "已取得萨瓦拉的礼物")
        self.assertNotEqual(p["steps"][14]["objective"], p["steps"][15]["objective"])

    def test_untrusted_paths(self):
        for link in (
            "http://www.gamepur.com/guides/destiny-2",
            "https://www.gamepur.com@localhost/guides/destiny-2",
            "https://www.gamepur.com:443/guides/destiny-2",
            "https://www.bilibili.com/",
            "https://www.youtube.com/watch?v=../",
            "https://d2.destinygamewiki.com/wiki/Special:Login",
        ):
            self.assertFalse(c.canonical(link))
