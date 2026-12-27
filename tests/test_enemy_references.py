"""Reference integrity. Set ORBIT_CHECK_REFERENCES=1 to read public chapter headings."""

from concurrent.futures import ThreadPoolExecutor
import json, os
from pathlib import Path
from urllib.parse import urlsplit, unquote
from unittest import TestCase, skipUnless

ROOT = Path(__file__).resolve().parents[1]
ENEMIES = json.loads((ROOT / "tools/enemies.json").read_bytes())
FACTS = json.loads((ROOT / "src/data/enemy-references.json").read_bytes())
MAPS = json.loads((ROOT / "src/data/hud-atlas.json").read_bytes())


class ReferenceIntegrity(TestCase):
    def test_enemies(self):
        self.assertEqual(
            set(FACTS), {row["id"].removeprefix("a-enemy-") for row in ENEMIES}
        )
        for key, facts in FACTS.items():
            url = urlsplit(facts["url"])
            self.assertEqual(url.scheme, "https")
            self.assertTrue(facts["attack"] and facts["mechanic"] and facts["proof"])
            if key.endswith("-champion"):
                self.assertEqual(url.hostname, "help.bungie.net")
                self.assertEqual(unquote(url.fragment), ":~:text=" + facts["proof"])
            else:
                self.assertEqual(url.hostname, "www.destinypedia.com")
                self.assertIn(url.fragment, {"Gameplay", "Destiny_2", "Overview"})
        self.assertIn("头部", FACTS["taken-goblin"]["weak"])
        self.assertIn("腹部", FACTS["goblin"]["weak"])
        self.assertIn("机灵", FACTS["lightbearer-knight"]["mechanic"])
        self.assertIn("胸", FACTS["tormentor"]["weak"])

    def test_encounters(self):
        paths = json.loads((ROOT / "src/data/routes.json").read_bytes())["paths"]
        active = {
            p["key"]: p
            for p in paths
            if p["category"] in ("地牢", "突袭") and not p.get("old")
        }
        self.assertEqual(set(MAPS), set(active))
        for key, entry in MAPS.items():
            self.assertRegex(entry["slug"], r"^[a-z0-9-]+$")
            self.assertEqual(
                set(entry["anchors"]), {s["id"] for s in active[key]["steps"]}
            )
            self.assertTrue(set(entry["charts"]).issubset(entry["anchors"]))
            self.assertTrue(
                all(a.startswith("enc-") for a in entry["anchors"].values())
            )
        self.assertEqual(
            list(MAPS["desert-perpetual"]["anchors"].values())[0],
            "enc-agraios-inherent",
        )
        self.assertEqual(list(MAPS["kings-fall"]["anchors"].values())[0], "enc-totems")

    @skipUnless(
        os.getenv("ORBIT_CHECK_REFERENCES") == "1", "optional publisher verification"
    )
    def test_sources_online(self):
        import requests
        from bs4 import BeautifulSoup
        from collections import defaultdict

        sources = defaultdict(list)
        for row in FACTS.values():
            page, section = row["url"].split("#", 1)
            self.assertIn(
                urlsplit(page).netloc, {"help.bungie.net", "www.destinypedia.com"}
            )
            sources[page].append((section, row["proof"]))
        for game in MAPS.values():
            self.assertRegex(game["slug"], r"^[a-z0-9-]+$")
            sources["https://atlas.ryndi.dev/activity/" + game["slug"]] = [
                (a, None) for a in game["anchors"].values()
            ]

        import threading

        local = threading.local()

        def verify(url):
            if not hasattr(local, "session"):
                local.session = requests.Session()
            try:
                page = local.session.get(url, timeout=(6, 10), allow_redirects=False)
            except (requests.Timeout, requests.ConnectionError):
                page = requests.get(url, timeout=(10, 18), allow_redirects=False)
            self.assertEqual(page.status_code, 200, url)
            tree = BeautifulSoup(page.content, "html.parser")
            for anchor, proof in sources[url]:
                if not anchor.startswith(":~:text="):
                    heading = tree.find(id=anchor)
                    self.assertTrue(heading, url + "#" + anchor)
                    if proof:
                        lines = []
                        for p in heading.find_all_next(["h2", "h3", "p", "li"]):
                            if p.name in ("h2", "h3"):
                                break
                            lines.append(p.get_text(" ", strip=True))
                        body = " ".join(lines)
                else:
                    body = tree.get_text(" ", strip=True)
                if proof:
                    self.assertTrue(
                        proof in " ".join(body.split()),
                        url + "#" + anchor + " " + proof,
                    )

        with ThreadPoolExecutor(max_workers=3) as workers:
            list(workers.map(verify, sources))
