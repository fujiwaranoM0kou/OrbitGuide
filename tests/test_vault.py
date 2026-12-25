"""Local-only checks. Item instances are fixtures. Ratings come from published rows."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import patch

import requests

from backend import wishlist, wishlist_update as updates
from backend.profile_data import definitions, describe_item, set_active

FUSION = 2366022261
NEGATIVE = 3222518097
# DIM Choosy Voltron line 42910, first part is the Manifest's enhanced equivalent.
PARTS = [3048246338, 1483536627, 968510818, 2594592626]


def item(iid, weapon=FUSION, **overrides):
    record = dict(
        describe_item(weapon),
        instanceId=str(iid),
        location="仓库",
        locked=False,
        lockable=True,
        equipped=False,
        transferStatus=0,
        quantity=1,
        light=300,
        stats={},
        perks=[],
    )
    record.update(overrides)
    return record


def rate(items, parts, plugs):
    db = definitions()["items"]
    sockets = {
        str(iid): {"sockets": [{"plugHash": h} for h in hashes]}
        for iid, hashes in parts.items()
    }
    for row in items:
        row["perks"] = [
            db[str(h)][0] for h in parts.get(int(row["instanceId"]), []) if h
        ]
    components = {"sockets": {"data": sockets}}
    if plugs is not None:
        components["reusablePlugs"] = {
            "data": {str(iid): {"plugs": ps} for iid, ps in plugs.items()}
        }
    profile = {
        "items": items,
        "characters": [
            {
                "id": str(idx),
                "role": name,
                "race": "Exo",
                "light": 300,
                "lastPlayed": "",
            }
            for idx, name in enumerate(["猎人", "泰坦", "术士"], 1)
        ],
        "characterId": "1",
        "vaultUsed": sum(i["location"] == "仓库" for i in items),
        "vaultCapacity": 700,
        "activity": {"name": "", "hash": 0},
        "currencies": [],
        "milestones": [],
    }
    wishlist.rate_inventory(profile, components, db)
    return profile


def fixture():
    rows = [
        item(
            1,
            gearTier=0,
            stats={
                "冲击力": 55,
                "射程": 44,
                "稳定性": 26,
                "操控性": 33,
                "填装速度": 48,
                "弹匣": 6,
            },
        ),
        item(2, gearTier=5, location="背包", characterId="1"),
        item(3, NEGATIVE),
        item(4, NEGATIVE, locked=True),
        item(5, 2767393525),
    ]
    plugs = {i: {} for i in range(1, 6)}
    plugs[1] = {
        "3": [
            dict(plugItemHash=2037312142, canInsert=True, enabled=True),
            dict(plugItemHash=2594592626, canInsert=False, enabled=True),
        ]
    }
    return rate(
        rows,
        {
            1: PARTS[:-1] + [0],
            2: [839105230],
            3: [839105230],
            4: [839105230],
            5: [839105230],
        },
        plugs,
    )


class VaultRatings(unittest.TestCase):
    def test_manifest_activation_switches_equivalences(self):
        self.addCleanup(set_active, None)
        with TemporaryDirectory() as folder:
            path = Path(folder) / "perk-pools.json"
            db = Path(folder) / "guardian-defs.json.gz"
            db.write_bytes(Path("public/guardian-defs.json.gz").read_bytes())
            path.write_bytes(Path("src/data/perk-pools.json").read_bytes())
            set_active(db)
            self.assertEqual(wishlist.index()[2], wishlist.bundled_index()[2])
            self.assertEqual(fixture()["items"][0]["roll"]["status"], "god")
            # Two namesakes in the same column cannot supply a unique base.
            path.write_text(
                json.dumps(
                    dict(
                        plugs={
                            1: dict(name="A"),
                            2: dict(name="A"),
                            3: dict(name="A"),
                            4: dict(name="B"),
                            5: dict(name="B"),
                        },
                        groups=[dict(tab="特性", base=[1, 2, 4], enhanced=[3, 5])],
                    )
                ),
                encoding="utf8",
            )
            set_active(db)
            self.assertEqual(wishlist.index()[2], {5: 4})
            self.assertNotEqual(fixture()["items"][0]["roll"]["status"], "god")
            path.write_text("broken", encoding="utf8")
            set_active(db)
            self.assertEqual(wishlist.index()[2], {})
            self.assertEqual(fixture()["items"][2]["roll"]["status"], "incomplete")
            set_active(None)
            self.assertEqual(wishlist.index()[2], wishlist.bundled_index()[2])

    def test_slot_mapping_and_edition(self):
        top, other, bad, locked, older = [r["roll"] for r in fixture()["items"]]
        self.assertEqual(top["status"], "god")
        best = top["examples"][0]
        self.assertEqual((best["line"], best["mode"]), (42910, "pve"))
        self.assertEqual([p["slot"] for p in best["perks"]], [0, 1, 2, 3])
        self.assertEqual(best["perks"][-1]["state"], "available")
        self.assertEqual(top["columns"][0]["plugs"][0]["base"], 839105230)
        self.assertEqual(len(top["columns"][3]["plugs"]), 1)
        self.assertEqual(top["columns"][3]["plugs"][0]["hash"], 2037312142)
        self.assertEqual(other["compareTo"], "1")
        self.assertEqual(other["status"], "miss")
        self.assertNotIn("compareTo", older)
        self.assertNotIn("compareTo", top)
        self.assertEqual(bad["status"], "review")
        self.assertEqual(bad["negative"]["line"], 331507)
        self.assertEqual(locked["status"], "protected")

    def test_hidden_or_blocked_never_matched(self):
        slots = [
            {"plugHash": 3048246338, "isVisible": False},
            {"plugHash": 1483536627, "isEnabled": False},
            {},
        ]
        self.assertEqual(
            wishlist.options(
                slots,
                {
                    "2": [
                        {"plugItemHash": 968510818, "enabled": True, "canInsert": False}
                    ]
                },
                {},
            ),
            {},
        )
        self.assertEqual(
            wishlist.assign([{1: True, 2: True}, {1: True, 3: False}]),
            ["active", "active"],
        )

    def test_protected_and_missing(self):
        for patch_value in [
            dict(tags=["已强化"]),
            dict(tags=["已塑形"]),
            dict(tags=["大师杰作"]),
            dict(tier="异域"),
            dict(locked=True),
            dict(lockable=False),
            dict(location="邮政"),
            dict(equipped=True),
            dict(tracked=True),
        ]:
            with self.subTest(patch_value):
                row = item(9, NEGATIVE, **patch_value)
                rate([row], {9: [839105230]}, {9: {}})
                self.assertEqual(row["roll"]["status"], "protected")
        for parts, plugs in [
            ({}, {}),
            ({9: [839105230]}, None),
            ({9: [839105230]}, {10: {}}),
            ({9: [0]}, {9: {}}),
        ]:
            row = item(9, NEGATIVE)
            rate([row], parts, plugs)
            self.assertEqual(row["roll"]["status"], "incomplete")

    def test_no_downgrade_from_postmaster_or_tie(self):
        rows = [item(1, location="邮政"), item(2), item(3)]
        rate(rows, {1: PARTS, 2: [839105230], 3: [839105230]}, {1: {}, 2: {}, 3: {}})
        self.assertTrue(all("compareTo" not in r["roll"] for r in rows))
        rate(rows, {1: PARTS, 2: PARTS, 3: PARTS}, {1: {}, 2: {}, 3: {}})
        self.assertTrue(all("compareTo" not in r["roll"] for r in rows))


class WishlistUpdates(unittest.TestCase):
    def setUp(self):
        self.work = TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.addCleanup(wishlist.set_edition, None)
        self.manager = updates.WishlistUpdate(self.work.name)
        self.original = wishlist.index()[0]["revision"]
        self.license = wishlist.archive().read("LICENSE")
        self.new_revision = "9" * 40

    def test_update_opt_in_and_weekly(self):
        with patch.object(
            updates,
            "_download",
            return_value=json.dumps([{"sha": self.original}]).encode(),
        ) as request:
            self.manager.refresh_if_due()
            request.assert_not_called()
            self.assertTrue(
                self.manager.rpc({"action": "schedule", "enabled": True})["enabled"]
            )
            status = self.manager.refresh_if_due()
            request.assert_called_once()
            self.assertEqual(status["next"] - status["checked"], updates.WEEK)
            self.assertFalse(status["error"])
            updates.WishlistUpdate(self.work.name).refresh_if_due()
            request.assert_called_once()
            with patch.object(time, "time", return_value=status["next"] + 1):
                self.manager.refresh_if_due()
            self.assertEqual(request.call_count, 2)
            self.assertIn(
                "error", self.manager.rpc({"action": "schedule", "enabled": "true"})
            )

    def test_invalid_or_offline_preserves_source(self):
        changed = json.dumps([{"sha": self.new_revision}]).encode()
        for replies in [
            [requests.RequestException()],
            [b"[]"],
            [b'[{"sha":"../bad"}]'],
            [changed, b"Different license"],
            [changed, self.license, b"truncated"],
            [changed, self.license, b"title:broken\ndimwishlist:item=-122&perks=432"],
            [changed, self.license, b"title:broken\ndimwishlist:item=-122"],
        ]:
            with self.subTest(replies=replies[0]), patch.object(
                updates, "_download", side_effect=replies
            ):
                status = self.manager.rpc({"action": "refresh"})
                self.assertTrue(status["error"])
                self.assertEqual(status["revision"], self.original)
                self.assertGreaterEqual(
                    status["next"], int(time.time()) + updates.RETRY - 2
                )
                self.assertFalse(status["checked"])

    def test_cache_restore_and_fallback(self):
        original = Path("build/pinned-choosy_voltron.txt")
        if not original.exists():
            self.skipTest("Optional pinned raw DIM fixture not present")
        # Retain the original rows and line numbers while changing the byte digest.
        raw = original.read_bytes() + b"\n"
        with patch.object(
            updates,
            "_download",
            side_effect=[
                json.dumps([{"sha": self.new_revision}]).encode(),
                self.license,
                raw,
            ],
        ):
            state = self.manager.rpc({"action": "refresh"})
        self.assertFalse(state["error"], state["error"])
        self.assertTrue(state["installed"])
        self.assertEqual(state["revision"], self.new_revision)
        self.assertEqual((state["positive"], state["negative"]), (294584, 53))
        wishlist.set_edition(None)
        restored = updates.WishlistUpdate(self.work.name)
        self.assertEqual(
            restored.rpc({"action": "state"})["revision"], self.new_revision
        )
        self.assertEqual(fixture()["items"][0]["roll"]["status"], "god")
        with patch.object(
            updates, "_download", side_effect=requests.RequestException()
        ):
            self.assertEqual(
                restored.rpc({"action": "refresh"})["revision"], self.new_revision
            )
        wishlist.set_edition(None)
        (Path(self.work.name) / "wishlist" / "dim-0.zip").write_bytes(
            b"interrupted write"
        )
        after = updates.WishlistUpdate(self.work.name).rpc({"action": "state"})
        self.assertTrue(after["error"])
        self.assertEqual(after["revision"], self.original)
