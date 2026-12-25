"""Check real published rows and the slot matcher without an account or API writes."""

import hashlib
from pathlib import Path
import unittest

from backend.profile_data import COMPONENTS
from backend.wishlist import aegis, archive, index, recommendations, assign, options
from tools.wishlist_data import AEGIS_DIGEST, AEGIS_FILE, labels


class WishlistTests(unittest.TestCase):
    def test_archive(self):
        info, src, _ = index()
        pos = neg = 0
        for name in archive().namelist():
            if not name[0].isdigit():
                continue
            for sid, line, *perks in recommendations(int(name[:-5])):
                if not perks:
                    self.assertIn("trash list", src[sid]["title"])
                    neg += 1
                else:
                    self.assertGreaterEqual(len(perks), 2)
                    pos += 1
        self.assertEqual((pos, neg), (info["positive"], info["negative"]))
        self.assertEqual((pos, neg), (294584, 53))

    def test_original_dim_rows(self):
        _, src, base = index()
        sid, line, *perks = next(
            r for r in recommendations(2366022261) if r[1] == 42910
        )
        self.assertEqual(perks, [839105230, 1483536627, 968510818, 2594592626])
        self.assertEqual(src[sid]["god"], ["pve"])
        self.assertIn("ep173", src[sid]["origin"])
        self.assertEqual(base[3048246338], perks[0])
        self.assertEqual(recommendations(3222518097)[0][1:], [331507])
        self.assertEqual(labels("god roll |tags:pvp")[1], [])
        self.assertEqual(labels("|tags:controller,god-pvp")[1], ["pvp"])

    def test_aegis(self):
        data = Path(archive().filename).parent / "aegis/endgame.txt"
        self.assertEqual(
            hashlib.sha256(data.read_bytes()).hexdigest(), AEGIS_DIGEST[AEGIS_FILE]
        )
        sheet, line, *perks = aegis()[1291040554][0]
        self.assertEqual(sheet["tier"], "S")
        self.assertEqual(sheet["god"], [])
        self.assertEqual(line, 4061)
        self.assertEqual(perks, [1840239774, 1561002382, 776531651, 2048641572])
        self.assertTrue(
            all(len(row) >= 4 for values in aegis().values() for row in values)
        )

    def test_different_sockets_required(self):
        self.assertIn("310", COMPONENTS.split(","))
        self.assertIsNone(assign([{3: True}, {3: False}]))
        self.assertEqual(
            assign([{1: False, 2: True}, {2: True}]), ["available", "active"]
        )
        self.assertEqual(options([], {}, {}), {})

    def test_missing_socket_cannot_match(self):
        self.assertIsNone(assign([{}]))
        self.assertEqual(
            assign([{1: True}, {2: False}, {3: True}, {4: True}]),
            ["active", "available", "active", "active"],
        )
