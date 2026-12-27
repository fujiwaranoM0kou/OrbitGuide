"""Exercise backup recovery using only disposable profile data."""

import hashlib
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from backend.guide_store import Library
from backend.hud_profiles import Diagrams
from backend.personal import GUEST, Personal


class MapRescue(TestCase):
    image = "data:image/jpeg;base64,/9j//9k="
    damaged = b"\xffbroken"

    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        Library(root)
        self.store = Personal(root)
        self.maps = Diagrams(root)
        self.maps.update(GUEST, "raid", self.image)
        self.path = self.maps._path(GUEST, "raid")
        self.store.save(GUEST, "scale", 1)
        self.name = self.store.backup(True)
        self.store.save(GUEST, "scale", 2)
        self.path.write_bytes(self.damaged)

    def copies(self):
        return [p.read_bytes() for p in self.maps.root.glob("*.damaged")]

    def test_v2_restores_over_bad_map_and_keeps_old_bytes(self):
        self.maps.update(GUEST, "later", self.image)
        self.store.restore(self.name)
        self.assertEqual(self.maps.read(GUEST, "raid"), self.image)
        self.assertEqual(self.copies(), [self.damaged])
        self.assertEqual(self.store.settings(GUEST)["scale"], 1)
        (rollback,) = set(self.store.list_backups()) - {self.name}
        with closing(sqlite3.connect(self.store.backups / rollback)) as db:
            self.assertEqual(
                db.execute("SELECT name FROM maps").fetchall(),
                [(self.maps._path(GUEST, "later").name,)],
            )

    def test_v1_and_daily_leave_corrupt_map_in_place(self):
        with closing(sqlite3.connect(self.store.backups / self.name)) as db, db:
            db.executescript("DROP TABLE maps; PRAGMA user_version=1;")
        self.store.backup()
        self.store.restore(self.name)
        self.assertEqual(self.path.read_bytes(), self.damaged)
        self.assertEqual(self.copies(), [self.damaged])
        self.assertEqual(self.store.settings(GUEST)["scale"], 1)

    def test_oversize_map_and_foreign_name(self):
        self.path.write_bytes(b"x" * 120)
        foreign = self.maps.root / "unknown.map"
        foreign.write_bytes(b"unrelated")
        with patch("backend.map_backup.LIMIT", 10):
            self.store.backup(True)
        self.assertEqual(self.copies(), [self.path.read_bytes()])
        self.assertEqual(foreign.read_bytes(), b"unrelated")

    def test_bad_import_rejected_even_with_matching_digest(self):
        bad = b"data:image/jpeg;base64,AAAA"
        with closing(sqlite3.connect(self.store.backups / self.name)) as db, db:
            db.execute(
                "UPDATE maps SET image=?,digest=?",
                (bad, hashlib.sha256(bad).hexdigest()),
            )
        with self.assertRaises(ValueError):
            self.store.restore(self.name)
        self.assertEqual(self.store.list_backups(), [self.name])
        self.assertEqual(self.store.settings(GUEST)["scale"], 2)
        self.assertEqual(self.path.read_bytes(), self.damaged)
        self.assertFalse(self.copies())

    def test_failed_rescue_never_overwrites_original(self):
        with patch("backend.map_backup.shutil.copyfile", side_effect=OSError):
            with self.assertRaises(OSError):
                self.store.restore(self.name)
        self.assertEqual(self.store.settings(GUEST)["scale"], 2)
        self.assertEqual(self.path.read_bytes(), self.damaged)
        self.assertFalse(self.copies())

    def test_database_failure_rolls_back_maps(self):
        with self.store.db() as db:
            db.execute(
                """CREATE TRIGGER fail BEFORE DELETE ON prefs
                BEGIN SELECT RAISE(ABORT, 'test rollback'); END"""
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.restore(self.name)
        self.assertEqual(self.store.settings(GUEST)["scale"], 2)
        self.assertEqual(self.path.read_bytes(), self.damaged)
        self.assertEqual(self.copies(), [self.damaged])
