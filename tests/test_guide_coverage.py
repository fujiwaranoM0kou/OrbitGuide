"""Coverage and queue checks. Uses published routes and temporary databases only."""

import json
from copy import deepcopy
from pathlib import Path
from tools.route_sections import FILE, enrich
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import urlsplit

from backend.guide_agent import catalog
from backend.guide_store import Library, c
from backend.guide_weekly import Cycle


class GuideCoverage(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.library = Library(self.root)

    def test_merged_chapter_index_is_reproducible(self):
        data = json.loads(FILE.read_bytes())
        self.assertEqual(enrich(deepcopy(data)), data)
        self.assertTrue(all(p["steps"] for p in data["paths"]))

    def test_sources_are_not_progress_placeholders(self):
        p = c.PAGES["shattered-throne"]
        self.assertIn("迷宫", p["steps"][0]["text"])
        self.assertEqual([s["num"] for s in p["steps"]], [1, 2, 3])
        gaps = self.library.gaps()
        self.assertNotIn("q2818924418", gaps["new-light"]["steps"])
        self.assertTrue(
            c.PAGES["new-light"]["steps"][6]["section"]["url"].endswith("&t=1822s")
        )
        for k, page in c.PAGES.items():
            if page["category"] in ("突袭", "地牢", "支线", "解谜", "异域任务", "打击"):
                self.assertNotIn(k, gaps)
            for s in page["steps"]:
                if s.get("section"):
                    link = urlsplit(s["section"]["url"])
                    self.assertEqual(link.scheme, "https")
                    if link.netloc == "www.youtube.com":
                        self.assertEqual(link.path, "/watch")
                        self.assertRegex(
                            link.query, r"^v=[A-Za-z0-9_-]{11}&t=\d{1,6}s$"
                        )
                    elif link.netloc == "www.bilibili.com":
                        self.assertRegex(link.path, r"^/video/BV[A-Za-z0-9]{10}/?$")
                        self.assertRegex(link.query, r"^t=\d{1,6}$")
                    else:
                        self.assertTrue(link.fragment)
                    self.assertNotIn(s["id"], gaps.get(k, {}).get("steps", []))
                elif s.get("origin") and not s.get("clip"):
                    self.assertIn(s["id"], gaps[k]["steps"])

    def test_empty_step_types(self):
        page = c.PAGES["lightblade"]
        with patch.dict(page, {"steps": []}):
            self.assertTrue(self.library.gaps()["lightblade"]["unsplit"])

    def test_alignment_keeps_manual_decisions(self):
        key = "lightblade"
        # Explicitly exercise a missing section even after the production guide is complete.
        missing = dict(c.PAGES[key]["steps"][0])
        for field in ("section", "clip"):
            missing.pop(field, None)
        scope = patch.dict(c.PAGES[key], {"steps": [missing]})
        scope.start()
        self.addCleanup(scope.stop)
        sid = self.library.gaps()[key]["steps"][0]
        row = catalog()["bv-BV1MBE665Eky"]
        row.update(issues=[], steps={}, possible={}, quote=row["title"])
        self.assertEqual(self.library.insert(key, row), "auto")
        point = dict(url=row["url"], part=0, quote=row["title"])
        self.library.extend(key, row["id"], [sid], {}, {sid: point})
        self.assertIn(sid, self.library.gaps()[key]["steps"])
        self.library.decide(key, row["id"], "dismiss", sid)
        self.assertEqual(
            self.library.extend(key, row["id"], [sid], {sid: point}, {}), 0
        )
        self.assertNotIn(sid, self.library.rows()[0]["possible"])
        self.assertFalse(self.library.public()[0]["pointers"])

    def test_version_signal_is_not_personal_tier(self):
        key = "lightblade"
        row = catalog()["bv-BV1MBE665Eky"]
        row.update(
            issues=[],
            steps={},
            possible={},
            quote=row["title"],
            title="S20 " + row["title"],
        )
        self.library.insert(key, row)
        review = self.library.review_rows()[0]
        self.assertIn("S20", review["version"])
        self.assertEqual(review["grade"], "C")
        self.assertNotIn("grade", self.library.rows()[0])

    def test_english_only_for_a_gap(self):
        cycle = Cycle(self.root)
        with patch.object(cycle, "search", return_value=[]) as search:
            cycle.scan_one(c.PAGES["prophecy"])
            self.assertEqual([v.args[1] for v in search.call_args_list], ["中文"])
            search.reset_mock()
            page = c.PAGES["lightblade"]
            missing = dict(page["steps"][0])
            for field in ("section", "clip"):
                missing.pop(field, None)
            with patch.dict(page, {"steps": [missing]}):
                cycle.scan_one(page)
            self.assertEqual(
                [v.args[1] for v in search.call_args_list], ["中文", "英文"]
            )

    def test_unsupported_short_title_goes_to_review(self):
        page = c.PAGES["lightblade"]
        stage = page["steps"][0]
        doc = dict(
            lang="中文",
            url="https://www.bilibili.com/video/BV1MBE665Eky/",
            site=c.src.BILI,
            title=page["name"],
            passages=[("P1", "跳过" + stage["text"])],
        )
        with patch.object(
            c.src,
            "post",
            return_value={"choices": [{"message": {"content": '{"matches":[[0,0]]}'}}]},
        ):
            good, review = c.align(
                page,
                doc,
                {stage["id"]},
                dict(model="", url="", key=""),
                None,
                lambda _: None,
                lambda _: None,
            )
        self.assertEqual(good, {})
        self.assertIn(stage["id"], review)
