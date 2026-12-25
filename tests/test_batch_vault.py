"""Batch writes use only in-memory fixtures. No external requests."""

from copy import deepcopy
import threading
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock
from backend.bungie import Account, Problem
from backend.operations import equipment_plan
from tests.test_vault import fixture

MEMBER = {"id": "self", "type": 3, "name": "fixture", "platform": "fixture"}


def batch(profile, ids, op="move", target="vault"):
    rows = []
    for iid in ids:
        item = next(i for i in profile["items"] if i["instanceId"] == str(iid))
        rows.append(
            dict(
                instanceId=str(iid),
                hash=item["hash"],
                source=item.get("characterId") or "vault",
                location=item["location"],
            )
        )
    return dict(characterId=profile["characterId"], items=rows, op=op, target=target)


class BatchEquipment(TestCase):
    def setUp(self):
        profile = fixture()
        for i in profile["items"]:
            i.update(slotCapacity=10)
        self.p = profile
        self.account = SimpleNamespace(
            profile=profile,
            history=[],
            cached=False,
            selected="self",
            accounts=[MEMBER],
            epoch=0,
            client=Mock(),
            public=SimpleNamespace(app=None),
            config=None,
            error="",
            wake=threading.Event(),
            lock=threading.RLock(),
            writing=threading.Lock(),
        )

    def submit(self, arg, confirm=lambda _: True):
        return Account.consult(
            self.account, "equipment", dict(action="vaultBatch", arg=arg), confirm
        )

    def test_lock_unlock_cancel(self):
        arg = batch(self.p, [1, 2], "lock")
        self.assertEqual(self.submit(arg, lambda _: False), {"cancelled": True})
        self.account.client.post.assert_not_called()
        calls, message = equipment_plan(self.p, MEMBER, "vaultBatch", arg)
        self.assertIn("锁定 2 件", message)
        self.assertEqual([body["state"] for _, body in calls], [True, True])
        self.assertEqual(self.submit(batch(self.p, [4], "unlock")), {"data": True})
        self.assertFalse(self.account.client.post.call_args.args[1]["state"])

    def test_reject_entire_invalid_batch(self):
        args = [
            batch(self.p, [1, 4], "lock"),
            batch(self.p, [1, 1]),
            batch(self.p, [2], "pull"),
            batch(self.p, [2], "move", "unknown"),
            batch(self.p, [1, 2], "lock"),
        ]
        args[-1]["items"][1]["hash"] = 0
        for arg in args:
            self.assertIn("error", self.submit(arg))
        self.account.client.post.assert_not_called()

    def test_freed_slot_and_cumulative_capacity(self):
        self.p["vaultCapacity"] = self.p["vaultUsed"]
        arg = batch(self.p, [2, 1], "move", "2")
        before = deepcopy(self.p)
        calls, msg = equipment_plan(self.p, MEMBER, "vaultBatch", arg)
        self.assertIn("3 次请求", msg)
        self.assertEqual([i["transferToVault"] for _, i in calls], [False, True, False])
        self.assertEqual([i["itemId"] for _, i in calls], ["1", "2", "2"])
        self.assertEqual(before, self.p)
        self.assertIn("已满", self.submit(batch(self.p, [2]))["error"])
        for row in self.p["items"]:
            row["slotCapacity"] = 1
        self.assertIn("已满", self.submit(arg)["error"])
        self.account.client.post.assert_not_called()

    def test_error_stops_queue_without_retry(self):
        self.account.client.post.side_effect = [True, Problem("Bungie 拒绝")]
        reply = self.submit(batch(self.p, [1, 2, 3], "lock"))
        self.assertIn("1/3", reply["error"])
        self.assertEqual(self.account.client.post.call_count, 2)
        self.assertTrue(self.account.wake.is_set())
        self.assertFalse(self.account.writing.locked())

    def test_transit_failure(self):
        self.account.client.post.side_effect = [True, TimeoutError()]
        reply = self.submit(batch(self.p, [2], "move", "2"))
        self.assertIn("可能仍在保险库", reply["error"])
        self.assertEqual(self.account.client.post.call_count, 2)

    def test_stale_snapshot(self):
        def change(_):
            self.p["items"][1]["locked"] = True
            return True

        self.assertIn("error", self.submit(batch(self.p, [1, 2], "lock"), change))
        self.account.client.post.assert_not_called()
        self.account.cached = True
        self.assertIn("error", self.submit(batch(self.p, [1], "lock")))
        self.account.client.post.assert_not_called()

    def test_account_changed_between_calls(self):
        def post(*_):
            self.account.epoch += 1
            return True

        self.account.client.post.side_effect = post
        reply = self.submit(batch(self.p, [1, 2], "lock"))
        self.assertIn("1/2", reply["error"])
        self.account.client.post.assert_called_once()
