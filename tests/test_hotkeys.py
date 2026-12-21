import unittest

from backend.hotkeys import DEFAULT, parse


class HotkeyTest(unittest.TestCase):
    def test_unique(self):
        self.assertEqual(len({parse(name) for name in DEFAULT.values()}), len(DEFAULT))

    def test_repeated_and_no_modifier(self):
        for combo in ("Ctrl+Ctrl+G", "G", "Alt+F4", "Ctrl+K", "Shift+Q", "Alt+Tab"):
            with self.subTest(combo=combo):
                self.assertRaises(ValueError, parse, combo)

    def test_vk_and_norepeat(self):
        self.assertEqual(parse("Alt+Q"), (0x4001, 81))
        self.assertEqual(parse("Ctrl+Shift+PageDown"), (0x4006, 34))
