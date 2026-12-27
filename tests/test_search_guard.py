import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import Mock, patch

from backend import guide_collect as collect


class SearchGuardTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cache = self.root / "guide-search-cache" / (
            hashlib.sha256(b"query").hexdigest() + ".json"
        )
        self.cache.parent.mkdir()
        self.post = self.enterContext(patch.object(collect.src, "post"))
        self.charge = Mock()
        self.good = dict(url="https://youtu.be/abcdefghijk", title="Destiny 2 Demo guide")

    def search(self):
        return collect.search(self.root, {"key": "test"}, "query", Event(), self.charge)

    def test_mixed_response_caches_valid_rows_only(self):
        self.post.return_value = dict(
            results=[None, {}, dict(self.good, title=1), self.good, dict(self.good, url=[])]
        )
        self.assertEqual(self.search(), [self.good])
        self.assertEqual(json.loads(self.cache.read_bytes()), [self.good])

    def test_bad_response_is_reported_and_not_cached(self):
        for response in (None, {}, {"results": {}}, {"results": [None]}):
            with self.subTest(response=response):
                self.post.return_value = response
                with self.assertRaises(collect.src.Problem):
                    self.search()
                self.assertFalse(self.cache.exists())

    def test_partial_cache_still_ranks_valid_row_without_charging(self):
        self.cache.write_text(json.dumps([{"title": "missing url"}, None, self.good]))
        rows = collect.collect(
            self.root, dict(name="Demo", category="主线"), "英文",
            {}, Event(), self.charge, alt="query",
        )
        self.assertEqual([row["id"] for row in rows], ["yt-abcdefghijk"])
        self.charge.assert_not_called()
        self.post.assert_not_called()

    def test_invalid_cache_refetched_but_empty_result_is_cached(self):
        self.cache.write_text('[{"title": "missing url"}]')
        self.post.return_value = dict(results=[])
        self.assertEqual(self.search(), [])
        self.assertEqual(self.search(), [])
        self.post.assert_called_once()
        self.charge.assert_called_once_with("search")
