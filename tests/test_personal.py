from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
import json, time, sqlite3
from backend.personal import Personal, GUEST
from backend.guide_store import Library
from backend.bungie import Account, renewable, token_reply
from backend.oauth_native import Problem


class Persistence(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "user.json").write_text(
            json.dumps({"scale": 1.25, "checks": ["step"], "unknown": "ignored"})
        )
        Library(self.root)
        self.s = Personal(self.root)

    def test_idempotent_migration(self):
        self.assertEqual(self.s.settings(GUEST), dict(scale=1.25, checks=["step"]))
        self.s.save(GUEST, "checks", [])
        self.assertEqual(Personal(self.root).settings(GUEST)["checks"], [])

    def test_owner_partition(self):
        self.s.save("one", "tiers", {"id": "S"})
        self.assertEqual(self.s.settings("two"), dict(scale=1.25))
        self.s.save("two", "scale", 1.5)
        self.assertEqual(self.s.settings("one")["scale"], 1.5)

    def test_encrypted_snapshot_and_restore(self):
        self.s.cache("scope", "profile", {"value": "privacy-check-sentinel"})
        f = self.s.backup(True)
        self.s.save(GUEST, "scale", 1)
        self.s.restore(f)
        self.assertEqual(self.s.settings(GUEST)["scale"], 1.25)
        self.assertNotIn(b"privacy-check-sentinel", self.s.path.read_bytes())
        self.assertNotIn(b"CREATE TABLE private", (self.s.backups / f).read_bytes())
        self.assertEqual(
            self.s.load("scope", "profile")["value"], "privacy-check-sentinel"
        )
        with self.assertRaises(ValueError):
            self.s.restore("../orbit.sqlite3")

    def test_public_invalid_reply(self):
        with self.assertRaises(Problem):
            token_reply({}, {})
        self.assertFalse(renewable({}, {}))
        self.assertFalse(
            renewable(
                {"secret": True}, {"refresh": True, "refreshUntil": time.time() - 1}
            )
        )
        self.assertTrue(
            renewable(
                {"secret": True}, {"refresh": True, "refreshUntil": time.time() + 300}
            )
        )

    def test_empty_start(self):
        account = Account(self.root, lambda: None)
        self.assertFalse(account.snapshot()["signed"])
        self.assertIsNone(account._next())
        self.assertNotIn("slots", account.snapshot(True))
        self.assertNotIn("token", account.snapshot())
        self.assertEqual(account.rpc("logout"), "")
