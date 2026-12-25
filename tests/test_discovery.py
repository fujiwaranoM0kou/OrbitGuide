"""Regression checks using public titles and IDs observed in the pilot."""

import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from backend import guide_agent as agent, guide_sources as sources, guide_model as model
from backend.guide_topics import BY_ID, classify, rank, WORD
from backend.oauth_native import Problem

DOCTRINE = "https://www.bilibili.com/video/BV1PeASeyEzF/"
TITLE = "《命运2》分离教义地牢全方位攻略，机制/打法/命学，溺水迷宫任务任务等。"
ROW = dict(
    sources.canonical(DOCTRINE),
    title=TITLE,
    author="独醉Ve",
    published="2025-02-24",
    keywords=[],
    note="",
)


class DiscoveryTests(unittest.TestCase):
    def pilot(self, **opts):
        return agent.Pilot(
            {}, dict(topics=["doctrine"], **opts), threading.Event(), lambda p: None
        )

    def test_old_links_and_tracking(self):
        items = agent.catalog()
        self.assertEqual(len(items), 213)
        self.assertIn("bv-BV1dy4y1g76m", items)
        self.assertIn(sources.canonical(DOCTRINE)["id"], items)
        self.assertEqual(
            sources.canonical(DOCTRINE + "?p=2&spm_id_from=x")["url"], DOCTRINE
        )
        self.assertIn(
            sources.canonical(
                "https://www.gamersky.com/handbook/202006/1297301_2.shtml"
            )["id"],
            items,
        )
        for link in (
            "http://www.bilibili.com/video/BV1PeASeyEzF",
            DOCTRINE.replace("com", "com.bad.org"),
            DOCTRINE.replace("www.", "user@www."),
            DOCTRINE + "../../",
            "file:///tmp",
        ):
            self.assertIsNone(sources.canonical(link))

    def test_specific_game_and_intent(self):
        task = BY_ID["doctrine"]
        found = classify(task, ROW)
        self.assertEqual(found["status"], "ready")
        self.assertEqual(found["evidence"]["机制"], ["原题", "机制"])
        self.assertEqual(classify(task, dict(ROW, author=""))["status"], "review")
        self.assertIsNone(
            classify(task, dict(ROW, title="命运2 地牢分离教义后续任务攻略"))
        )
        self.assertFalse(
            WORD["剧情"].search("Destiny 2 Origin Story: God Rolls & How to get it")
        )
        self.assertIsNone(classify(BY_ID["titan"], dict(ROW, title="青枫泰坦生存")))
        self.assertEqual(rank(BY_ID["edge"], "【命运2原声】救赎边缘Raid最终boss"), 0)
        self.assertIsNone(
            classify(
                BY_ID["void"],
                dict(
                    ROW, title="Destiny 2 Void Weapons: The Complete List", lang="英文"
                ),
            )
        )
        self.assertIsNone(
            classify(
                BY_ID["gambit"],
                dict(
                    ROW,
                    title="Destiny 2 Gambit Weapons, Armor & Triumphs: Updated Loot Pool",
                    lang="英文",
                ),
            )
        )

    def test_date_and_page_identity(self):
        data = {
            "@type": "VideoObject",
            "name": TITLE,
            "datePublished": "2025-02-24T01:40:00.000Z",
            "url": DOCTRINE,
            "author": {"name": "独醉Ve"},
        }
        html = '<script type="application/ld+json">' + json.dumps(data) + "</script>"
        self.assertEqual(sources.read_work(sources.canonical(DOCTRINE), html), ROW)
        with self.assertRaises(Problem):
            sources.read_work(
                sources.canonical("https://www.bilibili.com/video/BV1LBNGePExG/"), html
            )

    def test_duplicate_and_english_gap(self):
        pilot = self.pilot(english=True)
        pilot.cache[ROW["id"]] = ROW
        with patch.object(
            sources, "discover", side_effect=[[], [], [ROW, ROW]]
        ) as lists:
            result = pilot.scan()
            self.assertEqual(lists.call_count, 3)
        self.assertEqual(sum(x["id"] == ROW["id"] for x in result["rows"]), 1)
        self.assertEqual(result["tasks"][0]["state"], "中文已有直接匹配")
        self.assertEqual(result["merged"], 1)
        self.assertEqual(result["usage"]["models"], 0)
        self.assertNotIn("note", result["rows"][0])

    def test_failure_does_not_imply_gap(self):
        pilot = self.pilot(english=True)
        with patch.object(
            sources, "discover", side_effect=[[], [], Problem("HTTP 429")]
        ) as lists:
            with self.assertRaises(Problem):
                pilot.scan()
        self.assertEqual(lists.call_count, 3)
        self.assertEqual(pilot.report["errors"][0]["reason"], "HTTP 429")

    def test_cancellation_preserves_completed_report(self):
        with tempfile.TemporaryDirectory() as folder:
            a = agent.GuideAgent(Path(folder))
            a.output.write_bytes(b"{}")
            pilot = self.pilot()
            pilot.cancel.set()
            a.run(pilot)
            self.assertEqual(a.output.read_bytes(), b"{}")
            self.assertFalse(a.busy)
            self.assertIn("已停止", a.failure)

    def test_explicit_service_selection(self):
        with self.assertRaises(Problem):
            self.pilot(ai=True)
        with self.assertRaises(Problem):
            self.pilot(tavily=True)
        with self.assertRaises(Problem):
            self.pilot(cap=31)
        first = model.configure(
            {},
            dict(url="https://api.openai.com/v1", model="model", key="unit-test-only"),
        )
        with self.assertRaises(Problem):
            model.configure(first, dict(url="https://example.org/v1", model="model"))
        for url in (
            "http://example.org",
            "https://user@bad.org",
            "https://127.0.0.1/v1",
            "https://bad.org?query=1",
        ):
            with self.assertRaises(Problem):
                model.base_url(url)
        with tempfile.TemporaryDirectory() as folder:
            a = agent.GuideAgent(Path(folder))
            s = a.rpc(dict(action="save", **first))
            self.assertNotIn(first["key"], json.dumps(s))
            self.assertNotIn(first["key"].encode(), a.path.read_bytes())
            self.assertEqual(agent.GuideAgent(Path(folder)).config, first)
            a.rpc(dict(action="clear"))
            self.assertFalse(a.path.exists())

    def test_model_may_only_reference_existing_evidence(self):
        def parse(**kwargs):
            result = {
                "verdict": "相关",
                "quote": "分离教义",
                "tags": ["机制"],
                **kwargs,
            }
            data = {"choices": [{"message": {"content": json.dumps(result)}}]}
            return model.verdict(data, [TITLE], ["机制", "分离教义"])

        self.assertEqual(parse()["verdict"], "相关")
        with self.assertRaises(Problem):
            parse(quote="不存在的证据")
        with self.assertRaises(Problem):
            parse(tags=["大师难度"])
        self.assertIsNone(model.tokens({}))
        self.assertEqual(
            model.tokens({"usage": {"prompt_tokens": 1, "completion_tokens": 2}}),
            [1, 2],
        )
