"""Offline coverage for the public-definition updater. No account or API keys."""

import gzip
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from backend import manifest_update as m

ROOT = Path(__file__).resolve().parents[1]


def metadata():
    paths = {"zh-chs": {}, "en": {}}
    for lang, table in m.TABLES:
        key = f"Destiny{table}Definition"
        paths[lang][
            key
        ] = f"/common/destiny2_content/json/{lang}/{key}-{m.atlas.VERSION}.json"
    return dict(
        ErrorCode=1,
        Response=dict(version=m.BUNDLED_VERSION, jsonWorldComponentContentPaths=paths),
    )


def component_files():
    base = ROOT / "tools"
    return {
        (lang, table): (
            base / "atlas-cache" / f"{alias}.json"
            if alias
            else base / "guardian-cache" / f"{lang}_{table}.json"
        )
        for (lang, table), alias in m.TABLES.items()
    }


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.manager = m.ManifestUpdate(self.root)

    def test_reject_unexpected_url_or_mislabelled_component(self):
        key = "DestinyInventoryItemDefinition"
        raw = metadata()
        tables = raw["Response"]["jsonWorldComponentContentPaths"]
        for invalid in (
            "https://other.invalid/manifest.json",
            tables["en"][key],
            tables["zh-chs"][key] + "?path=..",
            tables["zh-chs"]["DestinyStatDefinition"],
        ):
            tables["zh-chs"][key] = invalid
            with self.assertRaises(m.UpdateError):
                m._parse_metadata(raw)

    def test_check_and_current_update_only_read_manifest(self):
        with patch.object(
            self.manager, "_chunks", return_value=[m._json(metadata())]
        ) as request:
            self.assertTrue(self.manager.check()["busy"])
            self.manager._worker.join(5)
            self.assertFalse(self.manager.status()["busy"])
            self.manager.update()
            self.manager._worker.join(5)
            self.assertEqual(
                [a.args[1] for a in request.call_args_list], [m.MANIFEST] * 2
            )
        state = self.manager.status()
        self.assertFalse(state["available"])
        self.assertFalse(state["error"])
        self.assertEqual(state["files"], 0)
        self.assertFalse(self.manager.root.exists())
        self.assertIsNone(self.manager.path("atlas.json"))

    def test_plain_check_skips_even_changed_components_and_detects_failure(self):
        self.manager._set(snapshot="")
        with patch.object(
            self.manager, "_chunks", return_value=[m._json(metadata())]
        ) as request:
            self.manager._run(False)
            self.assertEqual(request.call_count, 1)
        self.assertTrue(self.manager.status()["available"])
        with patch.object(self.manager, "_chunks", side_effect=m.requests.Timeout):
            self.manager._run(True)
        self.assertIn("网络", self.manager.status()["error"])
        self.assertEqual(self.manager.status()["snapshot"], "")
        self.assertFalse(self.manager.status()["busy"])

    def test_cache_requires_matching_source_and_valid_bytes(self):
        dest = self.root / "dest"
        cache = self.root / "cache"
        dest.mkdir()
        cache.mkdir()
        item = dest / "short.json"
        data = m._json(metadata())
        with patch.object(self.manager, "_chunks", return_value=[data]) as request:
            self.assertFalse(self.manager._component(None, "one", item, cache))
            item.unlink()
            self.assertTrue(self.manager._component(None, "one", item, cache))
            self.assertEqual(item.read_bytes(), data)
            (cache / "short.json.gz").write_bytes(b"corrupted")
            self.assertFalse(self.manager._component(None, "one", item, cache))
            self.assertFalse(self.manager._component(None, "two", item, cache))
            self.assertEqual(request.call_count, 3)

    def test_integrity_failure_and_cancellation_leave_pointer_unchanged(self):
        self.manager.root.mkdir()
        pointer = self.manager.root / "active.json"
        pointer.write_bytes(b"{}")
        self.manager._set(snapshot="")
        with patch.object(self.manager, "_chunks", return_value=[m._json(metadata())]):
            with patch.object(m, "_compile", side_effect=ValueError("schema")):
                self.manager._run(True)
            self.assertTrue(self.manager.status()["error"])
            self.assertEqual(pointer.read_bytes(), b"{}")
            self.manager.cancel()
            self.manager._run(True)
            self.assertIn("取消", self.manager.status()["error"])
            self.assertEqual(pointer.read_bytes(), b"{}")

    @unittest.skipUnless(
        all(p.is_file() for p in component_files().values()),
        "requires public component cache",
    )
    def test_offline_rebuild_from_real_bungie_components_and_atomic_restart(self):
        version, snapshot, paths = m._parse_metadata(metadata())
        files = component_files()
        by_path = {part: files[key] for key, part in paths.items()}

        def chunks(session, part, limit):
            with by_path[part].open("rb") as file:
                while chunk := file.read(m.CHUNK):
                    yield chunk

        with patch.object(self.manager, "_chunks", chunks):
            self.manager._install(None, version, snapshot, paths)
        self.assertTrue(self.manager.status()["restartRequired"])
        self.assertIsNone(self.manager.path("atlas.json"))
        next_start = m.ManifestUpdate(self.root)
        self.assertTrue(next_start.status()["active"])
        self.assertIsNone(next_start.path("../active.json"))
        for name in m.FILES[:2]:
            self.assertEqual(
                m._digest(next_start.path(name)), m._digest(ROOT / "src/data" / name)
            )
        name = m.FILES[2]
        with gzip.open(next_start.path(name)) as actual, gzip.open(
            ROOT / "public" / name
        ) as expected:
            self.assertEqual(json.load(actual), json.load(expected))
        pointer = self.manager.root / "active.json"
        saved = pointer.read_bytes()
        with patch.object(m, "_compile", side_effect=m.UpdateError("reject")):
            with patch.object(
                next_start,
                "_chunks",
                side_effect=AssertionError("unneeded network request"),
            ):
                with self.assertRaises(m.UpdateError):
                    next_start._install(None, version, snapshot, paths)
        self.assertEqual(next_start.status()["reused"], len(paths))
        self.assertEqual(pointer.read_bytes(), saved)
        next_start.path(name).write_bytes(b"damaged")
        self.assertFalse(m.ManifestUpdate(self.root).status()["active"])
