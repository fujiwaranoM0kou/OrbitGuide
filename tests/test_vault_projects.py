"""Tests run against isolated in-memory records. No game or identity requests."""

from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch
from backend.bungie import Account, Problem
from backend.operations import equipment_plan
from backend.profile_data import _loadout_sockets, fetch_profile, definitions
from tests import test_batch_vault as batch


class VaultProjectTests(TestCase):
    def setUp(self):
        fixture = batch.BatchEquipment()
        fixture.setUp()
        self.p = fixture.p
        self.account = fixture.account
        self.p["items"][0]["loadoutSockets"] = [
            dict(slot=2, hash=1, name="A", available=[dict(hash=2, name="B")])
        ]
        self.arg = batch.batch(self.p, [1, 3])
        self.arg["items"][0]["changes"] = [dict(slot=2, before=1, hash=2)]

    def run_set(self, confirm=True, fresh=None):
        with patch("backend.bungie.fetch_profile", return_value=fresh or self.p), patch(
            "backend.bungie.time.sleep"
        ):
            return Account.consult(
                self.account,
                "equipment",
                dict(action="vaultSet", arg=self.arg),
                lambda _: confirm,
            )

    def test_exact_requests_and_invariant(self):
        before = deepcopy(self.p)
        calls, msg = equipment_plan(self.p, batch.MEMBER, "vaultSet", self.arg)
        self.assertEqual(before, self.p)
        self.assertIn("A → B", msg)
        self.assertEqual(
            [path.split("/")[-2] for path, _ in calls],
            ["TransferItem", "TransferItem", "EquipItems", "InsertSocketPlugFree"],
        )
        self.assertEqual(set(calls[2][1]["itemIds"]), {"1", "3"})
        self.assertEqual(
            calls[-1][1]["plug"], dict(socketArrayType=0, socketIndex=2, plugItemHash=2)
        )
        self.assertEqual(self.run_set(False), {"cancelled": True})
        self.account.client.post.assert_not_called()

    def test_denies_changed_profile_and_unknown_plugs(self):
        changed = deepcopy(self.p)
        changed["items"][0]["location"] = "邮政"
        self.assertIn("error", self.run_set(fresh=changed))
        self.arg["items"][0]["changes"][0]["hash"] = 999
        self.assertIn("error", self.run_set())
        self.arg = batch.batch(self.p, [1, 2])
        self.assertIn("error", self.run_set())
        self.account.client.post.assert_not_called()

    def test_game_slot_revalidation(self):
        self.p["loadouts"] = [
            {
                "index": 0,
                "items": ["A"],
                "itemIds": ["1"],
                "plugs": ["X"],
                "slotItems": [{"itemInstanceId": "1", "plugItemHashes": [42]}],
            }
        ]
        changed = deepcopy(self.p)
        changed["loadouts"][0]["itemIds"] = ["2"]
        with patch("backend.bungie.fetch_profile", return_value=changed):
            reply = Account.consult(
                self.account,
                "equipment",
                {"action": "equipLoadout", "arg": "0"},
                lambda _: True,
            )
            self.assertIn("已变化", reply["error"])
        self.account.client.post.assert_not_called()
        with patch("backend.bungie.fetch_profile", return_value=self.p):
            reply = Account.consult(
                self.account,
                "equipment",
                {"action": "equipLoadout", "arg": "0"},
                lambda msg: "X" in msg,
            )
            self.assertEqual(reply, {"data": True})
            self.account.client.post.assert_called_once_with(
                "/Destiny2/Actions/Loadouts/EquipLoadout/",
                {"characterId": "1", "membershipType": 3, "loadoutIndex": 0},
            )

    def test_game_slot_requires_socket_details(self):
        self.p["loadouts"] = [
            {"index": 0, "items": ["A"], "itemIds": ["1"], "plugs": ["X"]}
        ]
        with self.assertRaisesRegex(Problem, "插槽详情"):
            equipment_plan(self.p, batch.MEMBER, "equipLoadout", "0")

    def test_game_slot_rechecks_duplicate_and_empty_sockets(self):
        mod = next(
            int(h)
            for h, d in definitions()["items"].items()
            if d[3] == "头盔护甲模组"
        )
        entries = [
            {"itemInstanceId": "1", "plugItemHashes": [mod, 0, mod]},
            {"itemInstanceId": "0", "plugItemHashes": [0]},
            {"itemInstanceId": "2", "plugItemHashes": [0]},
        ]
        raw = {
            "characters": {"data": {"1": {"classType": 1}}},
            "characterLoadouts": {"data": {"1": {"loadouts": [{"items": entries}]}}},
        }

        def project():
            return fetch_profile(lambda *_: raw, 3, "42", "1")

        self.account.profile = original = project()
        slot = original["loadouts"][0]
        self.assertEqual(slot["slotItems"], entries)
        self.assertEqual(slot["plugs"], [definitions()["items"][str(mod)][0]])
        action = {"action": "equipLoadout", "arg": "0"}
        for first, last in (
            ([mod, 0, 0], [0]),
            ([mod, mod, 0], [0]),
            ([mod, 0, 0], [mod]),
            ([mod, 0, mod], [123]),
        ):
            with self.subTest(first=first, last=last):
                entries[0]["plugItemHashes"][:] = first
                entries[2]["plugItemHashes"][:] = last
                changed = project()
                self.assertEqual(changed["loadouts"][0]["plugs"], slot["plugs"])
                with patch("backend.bungie.fetch_profile", return_value=changed):
                    reply = Account.consult(
                        self.account, "equipment", action, lambda _: True
                    )
                self.assertIn("已变化", reply["error"])
                self.account.client.post.assert_not_called()

        def change_during_confirmation(_):
            slot["slotItems"][0]["plugItemHashes"][2] = 0
            return True

        with patch("backend.bungie.fetch_profile", return_value=deepcopy(original)):
            reply = Account.consult(
                self.account, "equipment", action, change_during_confirmation
            )
        self.assertIn("已变化", reply["error"])
        self.account.client.post.assert_not_called()

    def test_failure_does_not_retry_or_continue(self):
        self.account.client.post.side_effect = [True, TimeoutError()]
        result = self.run_set()
        self.assertIn("1/4", result["error"])
        self.assertEqual(self.account.client.post.call_count, 2)
        self.assertFalse(self.account.writing.locked())

    def test_failed_equipping_stops_before_plug(self):
        self.account.client.post.side_effect = [
            True,
            True,
            dict(
                equipResults=[
                    dict(itemInstanceId="1", equipStatus=1),
                    dict(itemInstanceId="3", equipStatus=0),
                ]
            ),
        ]
        reply = self.run_set()
        self.assertIn("1/2", reply["error"])
        self.assertEqual(self.account.client.post.call_count, 3)
        self.assertTrue(self.account.wake.is_set())

    def test_success_all_writes_confirmed(self):
        self.account.client.post.side_effect = [
            True,
            True,
            dict(
                equipResults=[dict(itemInstanceId=i, equipStatus=1) for i in ("1", "3")]
            ),
            {},
        ]
        self.assertEqual(self.run_set(), {"data": True})
        self.assertEqual(self.account.client.post.call_count, 4)

    def test_kept_exotic_conflict(self):
        self.p["items"][1].update(
            tier="异域", characterId="1", equipped=True, location="已装备"
        )
        self.p["items"][2].update(tier="异域")
        self.arg = batch.batch(self.p, [3])
        self.assertIn("异域", self.run_set()["error"])
        self.account.client.post.assert_not_called()

    def test_only_snapshot_when_reported_empty_and_matching(self):
        self.p["items"] = [
            dict(
                slot=slot,
                instanceId=str(n + 1),
                name=slot,
                characterId="1",
                equipped=True,
            )
            for n, slot in enumerate(
                [
                    "动能武器",
                    "能量武器",
                    "威能武器",
                    "头盔",
                    "臂铠",
                    "胸部护甲",
                    "腿部护甲",
                    "职业护甲",
                ]
            )
        ]
        self.p["emptyLoadouts"] = [1]
        self.arg = dict(
            characterId="1",
            snapshot=1,
            items=[i["instanceId"] for i in self.p["items"]],
        )
        calls, _ = equipment_plan(self.p, batch.MEMBER, "vaultSet", self.arg)
        self.assertEqual(
            calls,
            [
                (
                    "/Destiny2/Actions/Loadouts/SnapshotLoadout/",
                    dict(characterId="1", membershipType=3, loadoutIndex=1),
                )
            ],
        )
        self.p["emptyLoadouts"] = []
        with self.assertRaises(Problem):
            equipment_plan(self.p, batch.MEMBER, "vaultSet", self.arg)
        self.account.client.post.assert_not_called()

    def test_inventory_projection(self):
        sample = {
            "profile": {"data": {"versionsOwned": 32}},
            "characters": {"data": {"1": {"classType": 1}}},
            "characterLoadouts": {
                "data": {
                    "1": {
                        "loadouts": [
                            {"items": []},
                            {
                                "items": [
                                    {"itemInstanceId": "0", "plugItemHashes": [12]}
                                ]
                            },
                            {"items": [{"itemInstanceId": "67"}]},
                            {},
                        ]
                    }
                }
            },
        }

        def get(_, params):
            self.assertIn("100", params["components"].split(","))
            return sample

        p = fetch_profile(get, 3, "42", "1")
        self.assertEqual(p["versionsOwned"], 32)
        self.assertIn("fieldProgress", p)
        self.assertEqual(p["emptyLoadouts"], [0])
        self.assertEqual(p["loadouts"][0]["itemIds"], ["67"])
        sample["profile"]["data"]["versionsOwned"] = True
        self.assertNotIn("versionsOwned", fetch_profile(get, 3, "42", "1"))

    def test_projection_excludes_hidden_nonreusable_and_unrecognized(self):
        a, b, c = [
            int(h)
            for h, d in definitions()["items"].items()
            if d[2] == 19 and d[3] == "头盔护甲模组"
        ][:3]
        socket = dict(isEnabled=True, isVisible=True, plugHash=a)
        choices = [
            dict(plugItemHash=b, enabled=True, canInsert=True),
            dict(plugItemHash=c, enabled=True, canInsert=False),
            dict(plugItemHash=0, enabled=True, canInsert=True),
        ]
        rows = _loadout_sockets(
            dict(
                sockets={
                    "data": {"11": {"sockets": [socket, dict(socket, isVisible=False)]}}
                },
                reusablePlugs={"data": {"11": {"plugs": {"0": choices}}}},
            ),
            "11",
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual([p["hash"] for p in rows[0]["available"]], [b])
