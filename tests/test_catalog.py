"""Verify the shipping index and Bungie identifiers without a user profile or fake server."""

import datetime
import json
from pathlib import Path
import re
import unittest
from urllib.parse import urlsplit
from backend.profile_data import definitions, describe_item
from backend.operations import SEARCH

ROOT = Path(__file__).resolve().parents[1]


def load(path):
    return json.loads((ROOT / path).read_bytes())


class CatalogTests(unittest.TestCase):
    def test_sources(self):
        pages = load("src/data/articles.json") + load("src/data/videos.json")
        self.assertEqual(len(pages), len({v["id"] for v in pages}))
        self.assertEqual(len(pages), len({v["url"] for v in pages}))
        for v in pages:
            self.assertNotIn("sections", v)
            self.assertTrue(v["title"] and v["category"] and v["sourceName"])
            self.assertEqual(
                datetime.date.fromisoformat(v["published"]).isoformat(), v["published"]
            )
            u = urlsplit(v["url"])
            self.assertEqual(u.scheme, "https")
            self.assertIn(
                u.hostname, ["www.vgover.com", "www.gamersky.com", "www.bilibili.com"]
            )
            if "video" in v:
                self.assertTrue(v["author"])
                self.assertEqual(v["video"], v["url"])
                self.assertRegex(u.path, r"^/video/BV[a-zA-Z0-9]{10}/$")
            if v.get("sourceTier"):
                self.assertIn(v["sourceTier"], v["title"])

    def test_activity_guide_linkage(self):
        topics = {
            v.get("topic")
            for v in load("src/data/videos.json") + load("src/data/articles.json")
            if v["kind"] == "guide"
        }
        db = definitions()
        mapped = {row[3] for row in db["activities"].values() if row[3]}
        self.assertFalse(mapped - topics)
        self.assertGreaterEqual(len(mapped), 30)
        actual = {i["id"] for i in load("src/data/atlas.json")}
        for h, r in db["items"].items():
            if r[7]:
                self.assertIn(describe_item(h)["atlasId"], actual)

    def test_route_manifest(self):
        rows = load("public/bungie-api.json")["operations"]
        self.assertEqual(len(rows), len({r["id"] for r in rows}))
        for r in rows:
            if r["read"]:
                if r["method"] == "POST":
                    self.assertEqual(SEARCH[r["id"]], r["path"])
                self.assertEqual(
                    set(re.findall(r"{([^}]+)}", r["path"])),
                    {p["name"] for p in r["params"] if p["kind"] == "path"},
                )
                self.assertNotIn("AwaGetActionToken", r["id"])
                self.assertNotIn("/Actions/", r["path"])
        self.assertEqual(
            set(SEARCH), {o["id"] for o in rows if o["read"] and o["method"] == "POST"}
        )

    def test_no_canned_stock_or_profiles(self):
        for path in [
            "public/snapshot.json",
            "public/vendor-names.json.gz",
            "src/data/guides.json",
            "tools/check-account.mjs",
        ]:
            self.assertFalse((ROOT / path).exists())
        for folder in ["src", "backend"]:
            for file in (ROOT / folder).iterdir():
                if file.suffix in [".tsx", ".ts", ".py"]:
                    self.assertNotRegex(
                        file.read_text("utf8").lower(),
                        r"kyberscorner|finishmock|synthetic-input-test|演示守护者",
                    )
