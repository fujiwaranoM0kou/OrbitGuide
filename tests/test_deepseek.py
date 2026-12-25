"""DeepSeek wire format and secret isolation. Never call a billable endpoint here."""

import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from backend import guide_model as model, guide_agent as agent
from backend.oauth_native import Problem

CONFIG = {"provider": "deepseek", "key": "unit-test-only"}
TASK = agent.BY_ID["doctrine"]


class DeepSeekTests(unittest.TestCase):
    def test_verify_does_not_commit_bad_key(self):
        with tempfile.TemporaryDirectory() as folder:
            d = agent.GuideAgent(Path(folder))
            with patch.object(
                model, "request", return_value='{"data":[{"id":"deepseek-flash"}]}'
            ) as call:
                s = d.rpc(dict(CONFIG, action="verify"))
                self.assertEqual(
                    call.call_args.args[0], "https://api.deepseek.com/models"
                )
                self.assertNotIn("body", call.call_args.kwargs)
                self.assertEqual(s["settings"]["model"], "deepseek-flash")
                self.assertTrue(s["settings"]["deepseek"])
                self.assertNotIn(CONFIG["key"], json.dumps(s))
                saved = d.path.read_bytes()
                with self.assertRaises(Problem):
                    d.rpc(dict(CONFIG, model="deepseek-v4-pro", action="verify"))
            with patch.object(model, "request", side_effect=Problem("HTTP 401")):
                with self.assertRaisesRegex(Problem, "密钥无效"):
                    d.rpc(dict(CONFIG, action="verify", key="another-test-value"))
            self.assertEqual(saved, d.path.read_bytes())
            self.assertEqual(d.config["key"], CONFIG["key"])

    def test_deepseek_chat_and_custom_compatibility(self):
        cfg = model.configure({}, CONFIG)
        source = agent.catalog()["bv-BV1LBNGePExG"]
        with patch.object(model, "post", return_value={}) as post:
            model.chat(cfg, dict(source, note="", keywords=[]), TASK[1], None)
            endpoint, payload, key, _ = post.call_args.args
            self.assertEqual(endpoint, "https://api.deepseek.com/chat/completions")
            self.assertEqual(key, CONFIG["key"])
            self.assertEqual(payload["response_format"]["type"], "json_object")
            self.assertEqual(payload["thinking"]["type"], "disabled")
            self.assertNotIn(key, json.dumps(payload))
            self.assertNotIn(source["url"], json.dumps(payload))
            other = dict(cfg, url="https://example.org/v1")
            model.chat(other, dict(source, note="", keywords=[]), TASK[1], None)
            self.assertNotIn("thinking", post.call_args.args[1])
            self.assertNotIn("response_format", post.call_args.args[1])
            with self.assertRaises(Problem):
                model.lookup(TASK[2], False, other, None, "DeepSeek")
            self.assertEqual(post.call_count, 2)

    def test_search_links_only_and_metering(self):
        source = agent.catalog()["bv-BV1LBNGePExG"]
        data = {"results": [source, dict(source, url="https://untrusted.example/")]}
        p = agent.Pilot(
            model.configure({}, CONFIG),
            dict(topics=["doctrine"], engine="DeepSeek"),
            threading.Event(),
            lambda p: None,
        )
        with patch.object(model, "post", return_value=data) as post:
            rows = p.extra_search(TASK, False)
            self.assertEqual([r["id"] for r in rows], [source["id"]])
            url, query, key, _ = post.call_args.args
            self.assertEqual(key, CONFIG["key"])
            self.assertEqual(url, "https://api.deepseek.com/v1/tools/search")
            self.assertFalse(query["need_content"])
            self.assertIn("site:www.bilibili.com", query["query"])
            self.assertEqual(p.usage["search"], 1)
            self.assertEqual(p.usage["unknownSearch"], 0)
            self.assertEqual(p.usage["models"], 0)
            self.assertNotIn(key, json.dumps(p.report))

    def test_shared_key_failure_stops_both(self):
        p = agent.Pilot(
            model.configure({}, CONFIG),
            dict(topics=["doctrine"], engine="DeepSeek", ai=True),
            threading.Event(),
            lambda p: None,
        )
        with patch.object(model, "post", side_effect=Problem("HTTP 402")) as post:
            self.assertEqual(p.extra_search(TASK, False), [])
            self.assertEqual(p.extra_search(TASK, True), [])
            p.review({}, TASK)
            self.assertEqual(post.call_count, 1)
            self.assertEqual(p.usage["unknownSearch"], 1)
            self.assertIn("余额不足", p.report["errors"][0]["reason"])
