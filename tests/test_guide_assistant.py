"""No network, DPAPI read or paid requests. Use the packaged catalogue unchanged."""

import json
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from backend import guide_assistant as assistant


def reply(picks):
    text = json.dumps({"picks": picks})
    return {
        "choices": [{"message": {"content": text}}],
        "usage": {"prompt_tokens": 128, "completion_tokens": 23},
    }


class AssistantTests(unittest.TestCase):
    def setUp(self):
        self.agent = SimpleNamespace(
            lock=threading.RLock(),
            config={
                "url": assistant.model.DEEPSEEK,
                "model": assistant.model.DEEPSEEK_MODELS[0],
                "key": "never-send-this-in-payload",
            },
        )
        self.ids = ["bv-BV1pZ421M7ps", "vg-106923"]
        self.rank = dict(
            action="rank",
            model=self.agent.config["model"],
            confirm=True,
            ids=self.ids,
            terms=["救赎的边缘", "机制"],
        )
        mocked = patch.object(assistant.model, "post")
        self.post = mocked.start()
        self.addCleanup(mocked.stop)

    def rpc(self, **changes):
        return assistant.assistant_rpc(self.agent, self.rank | changes)

    def test_state_and_invalid_requests_never_call_model(self):
        state = self.rpc(action="state")
        self.assertTrue(state["enabled"])
        self.assertIn("救赎的边缘", state["terms"])
        self.assertNotIn(self.agent.config["key"], str(state))
        for wrong in (
            {"action": "save"},
            {"confirm": 1},
            {"model": "unconfirmed-model"},
            {"terms": []},
            {"terms": ["my-private-search"]},
            {"ids": self.ids + ["u-private"]},
            {"ids": self.ids * 2},
            {"ids": [{}]},
        ):
            self.assertIn("error", self.rpc(**wrong))
        self.agent.config["url"] += ".example.org"
        self.assertFalse(self.rpc(action="state")["enabled"])
        self.assertIn("error", self.rpc())
        self.post.assert_not_called()

    def test_only_public_metadata_is_sent_once(self):
        self.post.return_value = reply([dict(index=1, quote="老四机制解析")])
        out = self.rpc(question="secret question", account={"name": "player name"})
        self.assertEqual(out["picks"], [dict(id=self.ids[1], quote="老四机制解析")])
        self.assertEqual(out["usage"], [128, 23])
        self.post.assert_called_once()
        url, body, key = self.post.call_args.args
        self.assertEqual(url, assistant.model.DEEPSEEK + "/chat/completions")
        self.assertEqual(key, self.agent.config["key"])
        for excluded in (key, "secret question", "player name", "https://", *self.ids):
            self.assertNotIn(excluded, str(body))
        self.assertNotIn(key, str(out))
        rows = json.loads(body["messages"][1]["content"])["候选"]
        self.assertEqual(list(rows[0]), ["index", "原题", "标签"])

    def test_bad_evidence_never_reaches_client(self):
        ok = dict(index=1, quote="老四机制解析")
        for wrong in (
            [dict(index=0, quote=ok["quote"])],
            [dict(index=1, quote="fabricated answer")],
            [dict(index=False, quote="救赎")],
            [dict(index=-1, quote="救赎")],
            [ok, ok],
            [ok, {}],
            "generate a guide",
        ):
            self.post.return_value = reply(wrong)
            out = self.rpc()
            self.assertIn("error", out)
            self.assertNotIn("picks", out)
            self.assertNotIn("fabricated answer", str(out))
        self.post.side_effect = RuntimeError(self.agent.config["key"])
        self.assertNotIn(self.agent.config["key"], str(self.rpc()))

    def test_busy_windows_do_not_duplicate_requests(self):
        with assistant._ranking:
            self.assertIn("error", self.rpc())
        self.post.assert_not_called()
