"""Simulated read-only GetProfile generations, no account or network access."""

from datetime import datetime, UTC
from threading import RLock
from unittest import TestCase
from unittest.mock import MagicMock, Mock, patch

from backend.bungie import Account
from backend.profile_data import fetch_activity, fetch_profile

NOW = 1800000000
MISSION = 658166179
FIRST, SECOND = 1826993016, 2881823111  # Same task text in The Witch Queen.


def stamp(delta=0):
    return datetime.fromtimestamp(NOW + delta, UTC).isoformat()


def objective(key, **changes):
    return dict({"objectiveHash": key, "complete": False, "visible": True}, **changes)


def fixture():
    return {
        "responseMintedTimestamp": stamp(),
        "characters": {"data": {"1": {"classType": 0}, "2": {"classType": 1}}},
        "characterActivities": {
            "data": {
                "1": {"currentActivityHash": 0},
                "2": {
                    "currentActivityHash": MISSION,
                    "dateActivityStarted": stamp(-300),
                },
            }
        },
        "characterInventories": {
            "data": {
                "1": {
                    "items": [{"itemHash": SECOND, "itemInstanceId": "90", "state": 2}]
                },
                "2": {"items": [{"itemHash": FIRST, "state": 2}]},
            }
        },
        "characterProgressions": {
            "data": {
                "1": {"uninstancedItemObjectives": {str(SECOND): [objective(1)]}},
                "2": {
                    "uninstancedItemObjectives": {
                        str(FIRST): [
                            objective(2, progress=0, completionValue=5, private="omit")
                        ]
                    }
                },
            }
        },
        "itemComponents": {
            "objectives": {"data": {"90": {"objectives": [objective(3)]}}}
        },
    }


class QuestContext(TestCase):
    def setUp(self):
        self.raw = fixture()
        self.get = Mock(return_value=self.raw)
        self.clock = self.enterContext(patch("time.time", return_value=NOW))

    def live(self):
        return fetch_activity(
            self.get, 3, "123", "1", with_guide=True, with_quests=True
        )[1]

    def test_one_follow_read_and_no_vault_leak(self):
        live = self.live()
        self.get.assert_called_once_with(
            "/Destiny2/3/Profile/123/", {"components": "200,201,202,204,301"}
        )
        self.assertEqual(live["characterId"], "2")
        self.assertEqual(live["startedAt"], stamp(-300))
        self.assertEqual(live["mintedAt"], stamp())
        self.assertEqual(
            live["questEvidence"],
            [
                {
                    "itemHash": FIRST,
                    "tracked": True,
                    "source": "CharacterProgressions",
                    "objectives": [
                        {"objectiveHash": 2, "progress": 0, "completionValue": 5}
                    ],
                }
            ],
        )
        profile = fetch_profile(self.get, 3, "123", "1")
        self.assertIn("301", self.get.call_args.args[1]["components"].split(","))
        self.assertEqual(profile["guideActivity"], live)
        self.assertEqual(profile["activity"]["hash"], 0)
        self.assertNotIn("questEvidence", profile["activity"])
        profile = fetch_profile(self.get, 3, "123", "1", with_quests=False)
        self.assertNotIn("301", self.get.call_args.args[1]["components"].split(","))
        self.assertIsNone(profile["guideActivity"])

    def test_two_tracked_quests_and_instance_ownership(self):
        self.raw["characterInventories"]["data"]["2"]["items"].extend(
            [
                {"itemHash": SECOND, "itemInstanceId": "91", "state": 2},
                {"itemHash": SECOND, "itemInstanceId": "92", "location": 4},
                {"itemHash": FIRST, "itemInstanceId": "93", "location": 2},
            ]
        )
        instances = self.raw["itemComponents"]["objectives"]["data"]
        for iid in ("91", "92", "93", "94"):
            instances[iid] = {"objectives": [objective(int(iid), activityHash=MISSION)]}
        rows = self.live()["questEvidence"]
        self.assertEqual(len(rows), 2)
        self.assertTrue(all(r["tracked"] for r in rows))
        instance = next(r for r in rows if r["itemHash"] == SECOND)
        self.assertEqual(instance["source"], "ItemObjectives")
        self.assertEqual(instance["objectives"], [{"objectiveHash": 91}])
        instances["91"]["dateCompleted"] = stamp(-2)
        self.assertEqual([r["itemHash"] for r in self.live()["questEvidence"]], [FIRST])

    def test_character_change_rejoin_and_ambiguous_start(self):
        entries = self.raw["characterActivities"]["data"]
        entries["1"] = {
            "currentActivityHash": MISSION,
            "dateActivityStarted": stamp(-300),
        }
        self.assertIsNone(self.live())
        entries["1"]["dateActivityStarted"] = stamp(-10)
        live = self.live()
        self.assertEqual(live["characterId"], "1")
        self.assertEqual({r["itemHash"] for r in live["questEvidence"]}, {SECOND})
        entries["1"]["dateActivityStarted"] = stamp(-5)
        self.assertNotEqual(live["startedAt"], self.live()["startedAt"])
        entries["1"]["dateActivityStarted"] = "bad"
        self.assertIsNone(self.live())

    def test_unavailable_inventory_and_hidden_or_unrelated_goals(self):
        bag = self.raw["characterInventories"]["data"]["2"]["items"]
        bag[0]["location"] = 4
        self.assertEqual(self.live()["questEvidence"], [])
        del self.raw["characterInventories"]
        self.assertFalse(self.live()["questEvidence"][0]["tracked"])
        progression = self.raw["characterProgressions"]["data"]["2"]
        progression["quests"] = [{"stepHash": SECOND}]
        progression["uninstancedItemObjectives"][str(FIRST)] = [
            objective(1, complete=True),
            objective(2, visible=False),
            objective(3, activityHash=MISSION + 1),
            objective(7, progress=10, completionValue=10),
            objective(0),
            None,
            {"objectiveHash": 4},
        ]
        self.assertEqual(self.live()["questEvidence"], [])
        self.raw["characterProgressions"]["data"] = None
        self.assertEqual(self.live()["questEvidence"], [])

    def test_no_evidence_for_expired_or_unbound_response(self):
        for value in (stamp(-160), stamp(31), None, "invalid"):
            self.raw["responseMintedTimestamp"] = value
            self.assertNotIn("questEvidence", self.live())
        self.raw["responseMintedTimestamp"] = stamp()
        for value in (None, stamp(1), "2026-12-01"):
            self.raw["characterActivities"]["data"]["2"]["dateActivityStarted"] = value
            self.assertNotIn("questEvidence", self.live())

    def worker(self):
        worker = object.__new__(Account)
        worker._clear_data()
        worker.lock = RLock()
        worker.config, worker.client, worker.follow = (
            {},
            Mock(session={"expires": NOW + 600}),
            True,
        )
        worker.owner, worker.store, worker.auth = "test", Mock(), Mock()
        worker.error = worker.renew_error = ""
        worker.epoch, worker.notify, worker.wake = 1, Mock(), Mock()
        worker.selected, worker.characters = "123", "1"
        worker.accounts = [{"id": "123", "type": 3}]
        worker.client.get = self.get
        worker._persist = Mock()
        return worker

    def test_follow_worker_keeps_evidence_out_of_profiles_and_cache(self):
        worker = self.worker()
        worker._next = Mock(side_effect=[("profile", None), ("activity", None)])
        with patch("backend.bungie.fetch_history", return_value=[]):
            self.assertTrue(worker._one())
        snapshot = worker.snapshot()
        self.assertEqual(snapshot["activity"]["characterId"], "2")
        self.assertEqual(snapshot["profile"]["characterId"], "1")
        self.assertNotIn("guideActivity", snapshot["profile"])
        self.assertNotIn(
            "guideActivity", worker.store.cache.call_args.args[2]["profile"]
        )
        self.raw["characterActivities"]["data"]["2"]["dateActivityStarted"] = stamp(-3)
        self.assertTrue(worker._one())
        self.assertEqual(self.get.call_count, 2)
        self.assertEqual(worker.snapshot(True)["activity"]["startedAt"], stamp(-3))
        self.assertEqual(worker.rpc("follow", False), "")
        self.assertIsNone(worker.snapshot(True)["activity"])
        self.assertEqual(worker.rpc("follow", True), "")
        self.assertIsNone(worker.snapshot(True)["activity"])

    def test_worker_expiry_and_out_of_order_poll(self):
        worker = self.worker()
        worker.profile = {"characterId": "1"}
        live = self.live()
        worker._record_activity(live)
        self.assertEqual(worker.snapshot(True)["activity"], live)
        self.clock.return_value = NOW + 160
        self.assertIsNone(worker.snapshot(True)["activity"])
        self.clock.return_value = NOW + 5
        worker._record_activity(dict(live, mintedAt=stamp(-10)))
        self.assertIsNone(worker.snapshot(True)["activity"])
        worker._record_activity(None)
        self.assertIsNone(worker.snapshot(True)["activity"])
        worker._record_activity(live)
        self.assertIsNone(worker.snapshot(True)["activity"])

    def test_profile_retry_preserves_orbit_cutoff_until_new_generation(self):
        worker = self.worker()
        worker.store.load.return_value = {}
        worker._next = Mock(return_value=("profile", None))
        worker._record_activity(self.live())
        self.clock.return_value = NOW + 5
        worker._record_activity(None)
        worker.client.get.side_effect = [
            TimeoutError(),
            {"destinyMemberships": [{"membershipId": "123", "membershipType": 3}]},
            self.raw,
            self.raw,
        ]
        with patch("backend.bungie.fetch_history", return_value=[]):
            self.assertTrue(worker._one())
            self.assertTrue(worker.error)
            self.assertTrue(worker._one())
            self.assertFalse(worker.error)
            self.assertEqual(worker.profile["characterId"], "1")
            self.assertIsNone(worker.snapshot(True)["activity"])
            self.clock.return_value = NOW + 10
            self.raw["responseMintedTimestamp"] = stamp(10)
            self.raw["characterActivities"]["data"]["1"] = {
                "currentActivityHash": MISSION,
                "dateActivityStarted": stamp(8),
            }
            self.assertTrue(worker._one())
            live = worker.snapshot(True)["activity"]
            self.assertEqual(live["mintedAt"], stamp(10))
            self.assertEqual(live["characterId"], "1")

    def test_profile_retry_with_different_membership_resets_orbit_cutoff(self):
        worker = self.worker()
        worker.store.load.return_value = {}
        worker._next = Mock(return_value=("profile", None))
        self.clock.return_value = NOW + 5
        worker._record_activity(None)
        worker.client.get.side_effect = [
            TimeoutError(),
            {"destinyMemberships": [{"membershipId": "456", "membershipType": 1}]},
            self.raw,
        ]
        with patch("backend.bungie.fetch_history", return_value=[]):
            self.assertTrue(worker._one())
            self.assertTrue(worker._one())
        self.assertEqual(worker.selected, "456")
        self.assertEqual(worker.snapshot(True)["activity"]["mintedAt"], stamp())

    def test_account_disconnect_clears_orbit_cutoff(self):
        worker = self.worker()
        worker.root = MagicMock()
        worker._record_activity(None)
        self.assertEqual(worker.rpc("logout"), "")
        self.assertEqual(worker.last_activity_minted, 0)
