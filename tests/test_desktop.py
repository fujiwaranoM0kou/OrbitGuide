"""Service limits, offline session behaviour, package integrity and read-only service calls."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
import time
import zipfile

from backend.bungie import Account, token_reply, renewable, Reauthorize
from backend.guide_schedule import Weekly
from backend.meter import Meter, Quota
from backend.manifest_update import ManifestUpdate
from backend.personal import Personal
from backend.services import Services
from backend import release_channel as releases


class Desktop(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_budget_is_atomic(self):
        meter = Meter(self.root)
        meter.update({"model": 2, "search": 0})
        self.assertIsNone(meter.reserve("https://www.bungie.net/"))
        with self.assertRaises(Quota):
            meter.reserve("https://api.deepseek.com/tools/search")
        with self.assertRaises(ValueError):
            meter.update({"model": True, "search": -1})

        def reserve(_):
            try:
                return Meter(self.root).reserve(
                    "https://api.deepseek.com/chat/completions"
                )
            except Quota:
                return None

        with ThreadPoolExecutor(max_workers=5) as pool:
            reservations = list(filter(None, pool.map(reserve, range(12))))
        self.assertEqual(len(reservations), 2)
        meter.settle(
            reservations[0],
            {"model": "deepseek-flash"},
            {"usage": {"prompt_tokens": 100, "completion_tokens": 100}},
        )
        meter.settle(reservations[1], {}, {})
        row = meter.status()["rows"]["model"]
        self.assertEqual((row["attempts"], row["success"], row["missing"]), (2, 2, 1))
        self.assertAlmostEqual(row["maxCost"], 0.001)

    def test_refresh_changes_at_renewal(self):
        config = {"secret": True}
        reply = dict(
            access_token="sentinel",
            expires_in=3600,
            refresh_token="first",
            refresh_expires_in=6000,
        )
        self.assertFalse(renewable({}, token_reply(reply, {})))
        first = token_reply(reply, config)
        self.assertTrue(renewable(config, first))
        self.assertAlmostEqual(first["expires"] - first["renewAt"], 180)
        fresh = token_reply({**reply, "refresh_token": "second"}, config, first)
        self.assertEqual(fresh["refresh"], "second")
        self.assertEqual(first["refresh"], "first")
        with self.assertRaises(Reauthorize):
            token_reply(
                {**reply, "membership_id": "changed"},
                config,
                {**first, "uid": "unchanged"},
            )

    def test_expired_session_stripped(self):
        store = Personal(self.root)
        account = Account(self.root, lambda: None, store)
        account.owner = "scope"
        expired = dict(token="sentinel", expires=time.time() - 60, label="expired")
        store.select(account.owner, expired)
        account._resume(expired)
        self.assertFalse(account.snapshot()["signed"])
        self.assertEqual(store.load(account.owner, "session"), dict(label="expired"))

    def test_service_status(self):
        store = Personal(self.root)
        desk = SimpleNamespace(
            data={},
            store=store,
            weekly=Weekly(self.root, True),
            account=Account(self.root, lambda: None, store),
            manifest=ManifestUpdate(self.root),
        )
        svc = Services(desk, True)
        state = svc.rpc({"action": "backup"})
        self.assertEqual(len(state["backups"]), 1)
        self.assertFalse(state["account"]["signed"])
        self.assertFalse(state["prefs"]["startup"])
        self.assertFalse(state["prefs"]["overlay"])
        with self.assertRaises(ValueError):
            svc.rpc({"action": "prefs", "key": "startup", "value": True})

    def test_reject_bad_archive(self):
        package = self.root / "invalid.zip"
        with zipfile.ZipFile(package, "w") as z:
            z.writestr("OrbitGuide/../outside", "")
        with self.assertRaises(ValueError):
            releases.unpack(package, self.root)
        self.assertFalse((self.root / "outside").exists())
        with self.assertRaises(ValueError):
            releases.version("2.3.1-preview")
        self.assertGreater(releases.version("v2.10.1"), releases.version("v2.3.9"))

    def test_require_matching_fingerprint(self):
        folder = self.root / "bundle"
        folder.mkdir()
        exe = folder / "OrbitGuide.exe"
        exe.write_bytes(b"")
        info = dict(path=str(exe), hash=releases.fingerprint(folder))
        self.assertEqual(releases.verified_exe(info), exe)
        (folder / "modified").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            releases.verified_exe(info)
