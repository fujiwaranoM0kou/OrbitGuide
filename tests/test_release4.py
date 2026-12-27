"""4.0 regression checks use public tables and disposable folders only."""

import base64, json, sqlite3, tempfile, gzip
from contextlib import closing
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from backend import field_progress as fp
from backend.manifest_update import ManifestUpdate
from backend.hud_profiles import Diagrams
from backend.guide_store import Library
from backend.personal import Personal, GUEST
from tools import field_data as fd


class Release4(TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.lib = Library(self.home)
        self.store = Personal(self.home)
        self.image = (
            "data:image/jpeg;base64,"
            + base64.b64encode((fd.BASE / "public/art/story.jpg").read_bytes()).decode()
        )
        self.maps = Diagrams(self.home)

    def test_restore_includes_attachments_without_destroying_later_maps(self):
        self.maps.update(GUEST, "last-wish", self.image)
        self.store.save(GUEST, "agenda", {"focus": "副本"})
        name = self.store.backup(True)
        self.store.save(GUEST, "agenda", {})
        self.maps.update(GUEST, "last-wish", None)
        self.maps.update(GUEST, "prophecy", self.image)
        self.store.restore(name)
        self.assertEqual(self.maps.read(GUEST, "last-wish"), self.image)
        self.assertEqual(self.maps.read(GUEST, "prophecy"), self.image)
        self.assertEqual(self.store.settings(GUEST)["agenda"]["focus"], "副本")

    def test_invalid_attachment_never_changes_local_state(self):
        self.maps.update(GUEST, "prophecy", self.image)
        name = self.store.backup(True)
        with closing(sqlite3.connect(self.store.backups / name)) as db, db:
            db.execute("UPDATE maps SET name='../wrong.map'")
        self.store.save(GUEST, "agenda", {"focus": "装备"})
        with self.assertRaises(ValueError):
            self.store.restore(name)
        self.assertEqual(self.store.settings(GUEST)["agenda"]["focus"], "装备")
        self.assertFalse((self.home / "wrong.map").exists())

    def test_v1_backward_compatible(self):
        name = self.store.backup(True)
        with closing(sqlite3.connect(self.store.backups / name)) as db, db:
            db.execute("DROP TABLE maps")
            db.execute("PRAGMA user_version=1")
        self.maps.update(GUEST, "prophecy", self.image)
        self.store.restore(name)
        self.assertEqual(self.maps.read(GUEST, "prophecy"), self.image)

    def test_translation_preserves_per_line_numbers(self):
        from backend.clarity import verified_lines

        self.assertEqual(
            verified_lines(
                ["+20% for 5.3s"], json.dumps({"lines": ["+20% 持续 5.3 秒"]})
            ),
            ["+20% 持续 5.3 秒"],
        )
        for rows in (
            ["+20% 持续 53 秒"],
            ["+20", "5.3"],
            ["+20% 5.3 https://example.org"],
        ):
            with self.assertRaises(ValueError):
                verified_lines(["+20% for 5.3s"], json.dumps({"lines": rows}))

        for en, zh in (("-.5%", "5%"), ("- 10%", "10%"), ("+.15", "+15")):
            with self.assertRaises(ValueError):
                verified_lines([en], json.dumps({"lines": [zh]}))

    def test_weekly_migration_independent_of_startup(self):
        import sys
        from types import SimpleNamespace
        from unittest.mock import Mock
        from backend import services

        app = object.__new__(services.Services)
        app.prefs = {"startup": True}
        app.log = Mock()
        app.d = SimpleNamespace(store=self.store, weekly=SimpleNamespace(lib=self.lib))
        self.lib.put(enabled=True, scheduled="old")
        self.store.cache(
            "system", "switch", {"source": "old", "destination": sys.executable}
        )
        with patch.object(services.tray, "startup", side_effect=OSError), patch.object(
            services, "scheduler"
        ) as register:
            app.finish_switch()
            register.assert_called_once_with(True, Path(sys.executable))
            self.assertEqual(self.lib.get("scheduled"), sys.executable)
            self.assertTrue(self.lib.get("enabled"))
            app.finish_switch()
            self.assertEqual(register.call_count, 1)

    def test_progress_visibility(self):
        row = fp.bundle()["catalyst"]["2907129557"]
        h = row["objectives"][0]
        rec = dict(
            state=4,
            objectives=[dict(objectiveHash=h, progress=140, completionValue=500)],
        )
        raw = dict(profileRecords=dict(data=dict(records={str(row["record"]): rec})))
        x = fp.collect(raw, "")
        self.assertEqual(
            x[str(row["record"])],
            dict(complete=False, goals=[dict(hash=h, value=140, total=500)]),
        )
        rec["state"] = 16
        self.assertFalse(fp.collect(raw, ""))
        self.assertFalse(fp.collect({}, ""))
        self.assertTrue(fp.bundle()["patterns"]["3281285075"]["record"])

    def test_field_refresh(self):
        field = fp.FieldIndex(self.home, ManifestUpdate(self.home))
        raw = json.loads(
            gzip.decompress((fd.BASE / "tools/field-sources.json.gz").read_bytes())
        )
        with patch.object(fp, "download", return_value=raw):
            self.assertFalse(field.refresh()["changed"])
        self.assertIsNone(field.active)
        active = fp.FieldIndex(self.home, ManifestUpdate(self.home)).active
        self.assertEqual(active["patterns"], fp.bundle()["patterns"])
        self.assertEqual(active["drops"], fp.bundle()["drops"])
        old = field.path.read_bytes()
        with patch.object(fp, "download", return_value=[{}, {}]):
            self.assertIn("error", field.refresh())
            self.assertEqual(field.path.read_bytes(), old)
