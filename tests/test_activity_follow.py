"""Read-only component joins. No OAuth client, inventory or account requests."""

from unittest import TestCase
from backend.profile_data import _guide_activity, fetch_activity


class ActivityFollow(TestCase):
    def test_pinned_character_and_playing_character_are_independent(self):
        stamp = "2026-12-22T05:37:22Z"
        calls = []

        def public_fields(path, params):
            calls.append(params)
            return {
                "responseMintedTimestamp": stamp,
                "characters": {"data": {"1": {"classType": 0}, "2": {"classType": 1}}},
                "characterActivities": {
                    "data": {
                        "1": {
                            "currentActivityHash": 0,
                            "lastCompletedStoryHash": 2192826039,
                        },
                        "2": {
                            "currentActivityHash": 1725925815,
                            "currentActivityModeType": 2,
                        },
                    }
                },
            }

        pinned, live = fetch_activity(public_fields, 3, "1", "1", with_guide=True)
        self.assertEqual(calls, [{"components": "200,204"}])
        self.assertEqual(pinned["hash"], 0)
        self.assertEqual(live["role"], "猎人")
        self.assertEqual(live["mintedAt"], stamp)
        self.assertEqual(live["name"], "交流: 传说")

    def test_no_guide_for_orbit_or_history(self):
        self.assertIsNone(_guide_activity({}, []))
        self.assertIsNone(
            _guide_activity(
                {
                    "characterActivities": {
                        "data": {
                            "1": {
                                "currentActivityHash": 0,
                                "currentPlaylistActivityHash": 2192826039,
                                "lastCompletedStoryHash": 1725925815,
                            }
                        }
                    }
                },
                [],
            )
        )

    def test_character_ambiguity(self):
        entries = {
            "1": {"currentActivityHash": 1725925815},
            "2": {"currentActivityHash": 2192826039},
        }
        data = {"characterActivities": {"data": entries}}
        self.assertIsNone(_guide_activity(data, []))
        entries["1"]["dateActivityStarted"] = "2026-12-22T05:00:00Z"
        entries["2"]["dateActivityStarted"] = "2026-12-22T05:25:00Z"
        self.assertEqual(_guide_activity(data, [])["hash"], 2192826039)
