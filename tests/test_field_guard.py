"""Offline catalog checks against the shipped public definitions."""

import gzip
import json
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

from backend import field_progress as fp
from tools import field_data as fd


class FieldGuard(TestCase):
    def setUp(self):
        home = TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.addCleanup(setattr, fp, "_visible", fp._visible)
        self.manifest = Mock()
        self.manifest.path.return_value = None
        self.field = fp.FieldIndex(home.name, self.manifest)
        self.source = json.loads(
            gzip.decompress((fd.BASE / "tools/field-sources.json.gz").read_bytes())
        )
        self.tables, self.catalysts = self.source
        self.saved = json.dumps(dict(data=self.source, checked=1)).encode()
        self.field.path.write_bytes(self.saved)

    def assert_rejected(self):
        with patch.object(fp, "download", return_value=self.source):
            self.assertIn("error", self.field.refresh())
        self.assertEqual(self.field.path.read_bytes(), self.saved)

    def test_missing_objectives_rejected_on_refresh_and_restart(self):
        for row in self.catalysts.values():
            row.pop("primaryObjectiveHashes", None)
        self.assert_rejected()
        self.field.path.write_text(json.dumps(dict(data=self.source, checked=2)))
        restored = fp.FieldIndex(self.field.path.parent, self.manifest)
        fallback = json.loads(restored.read())
        self.assertTrue(fallback["warning"])
        self.assertEqual(fallback["catalyst"], fp.bundle()["catalyst"])

    def test_foreign_objective_even_if_it_exists_in_manifest(self):
        first, second, *_ = self.catalysts.values()
        first["primaryObjectiveHashes"] = second["primaryObjectiveHashes"]
        self.assert_rejected()

    def test_valid_records_cannot_be_reassigned_en_masse(self):
        rows = list(self.catalysts.values())
        for row in rows[1:]:
            row["record"] = rows[0]["record"]
            row["primaryObjectiveHashes"] = rows[0]["primaryObjectiveHashes"]
        self.assert_rejected()

    def test_lost_items_despite_intact_activities_and_encounters(self):
        item = next(iter(fp.bundle()["drops"].values()))[0]["items"][0]
        for table in self.tables.values():
            for group in [table, *table.get("encounters", [])]:
                if group.get("dropTable"):
                    group["dropTable"] = {str(item["hash"]): {}}
        self.assert_rejected()

    def test_small_update_preserves_valid_untranslated_goal(self):
        untranslated = "2200470033"
        del self.catalysts[next(k for k in self.catalysts if k != untranslated)]
        with patch.object(fp, "download", return_value=self.source):
            self.assertTrue(self.field.refresh()["changed"])
        restored = fp.FieldIndex(self.field.path.parent, self.manifest)
        row = restored.active["catalyst"][untranslated]
        self.assertTrue(row["objectives"])
        self.assertEqual(row["goals"], [])
