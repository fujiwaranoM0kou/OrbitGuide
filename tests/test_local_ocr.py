"""Offline-only crop bridge tests. The live smoke input is a repository asset."""

import base64
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, skipUnless
from unittest.mock import patch

from backend import local_ocr as ocr

SCREENSHOT = Path(__file__).resolve().parents[1] / "docs" / "agenda.png"
PNG_HEADER = "iVBORw0KGgo="
JPEG_HEADER = "/9j/"
# A synthetic 32 x 32 white JPEG. No imaging dependency for the tests.
BLANK_JPEG = (
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkS"
    "Ew8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAg"
    "ACABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA"
    "/9oACAEBAAA/AL+AAAAA/9k="
)


class CropBridge(TestCase):
    def test_supported_images_and_language_aliases(self):
        for image, kind, tag, expected in [
            (PNG_HEADER, "png", "auto", "auto"),
            ("data:image/png;base64," + PNG_HEADER, "png", "zh", "zh-CN"),
            ("data:image/jpeg;base64," + JPEG_HEADER, "jpeg", "en", "en-US"),
            (JPEG_HEADER, "jpeg", "en-US", "en-US"),
        ]:
            with self.subTest(tag=tag), patch.object(
                ocr, "_run", return_value=("目标 2/3", "zh-CN")
            ) as worker:
                result = ocr.recognize(image, tag)
                self.assertTrue(result["ok"])
                self.assertEqual(result["text"], "目标 2/3")
                worker.assert_called_once_with(
                    ocr._scan, kind, ocr._FORMATS[kind], expected
                )

    def test_does_not_accept_urls_paths_svg_or_mismatched_mime(self):
        with patch.object(ocr, "_run") as worker:
            for image in [
                None,
                False,
                "",
                "https://example.invalid/sample.png",
                str(SCREENSHOT),
                "data:image/svg+xml;base64,PHN2Zy8+",
                "data:image/jpeg;base64," + PNG_HEADER,
                "data:image/png;base64," + JPEG_HEADER,
                PNG_HEADER + "!",
                "非法输入",
            ]:
                result = ocr.recognize(image)
                self.assertFalse(result["ok"])
                self.assertEqual(result["text"], "")
            self.assertFalse(ocr.recognize(PNG_HEADER, "de")["ok"])
            worker.assert_not_called()

    def test_size_limits_before_bitmap_allocation(self):
        with patch.object(ocr, "_MAX_BYTES", 7), patch.object(ocr, "_run") as worker:
            self.assertFalse(ocr.recognize(PNG_HEADER)["ok"])
            self.assertFalse(ocr.recognize("A" * 100)["ok"])
            worker.assert_not_called()
        ocr._check_size(4096, 2048, 10000)
        for dimensions in [
            (0, 5, 10000),
            (4097, 1, 10000),
            (4096, 2049, 10000),
            (1025, 1, 1024),
        ]:
            with self.assertRaises(ocr._CropError):
                ocr._check_size(*dimensions)

    def test_failures_do_not_leak_image_or_native_errors(self):
        with patch.object(ocr, "_run", side_effect=RuntimeError("do not echo")):
            self.assertFalse(ocr.status()["available"])
            result = ocr.recognize(PNG_HEADER)
            self.assertFalse(result["ok"])
            self.assertNotIn("do not echo", str(result))
            self.assertNotIn(PNG_HEADER, str(result))
        with patch.object(ocr, "_run", side_effect=TimeoutError):
            self.assertIn("超时", ocr.recognize(PNG_HEADER)["error"])
        with patch.object(ocr, "_run", return_value=[]):
            self.assertFalse(ocr.status()["available"])
        with patch.object(ocr, "_run", return_value=("", "")):
            self.assertIn("没有识别到文字", ocr.recognize(PNG_HEADER)["error"])
        with ocr._BUSY:
            self.assertIn("稍后", ocr.recognize(PNG_HEADER)["error"])

    def test_preserves_lines_numbers_and_english_spaces(self):
        result = SimpleNamespace(
            lines=[
                SimpleNamespace(text=t)
                for t in (" 目 标 2/3 ", "", "Do not enter", "不 要 向 左")
            ]
        )
        self.assertEqual(ocr._lines(result), "目标 2/3\nDo not enter\n不要向左")


@skipUnless(SCREENSHOT.is_file(), "Repository screenshot unavailable")
class WindowsSmoke(TestCase):
    def test_windows_ocr_on_bundled_agenda(self):
        info = ocr.status()
        if not info["available"]:
            self.skipTest(info["error"])
        image = "data:image/png;base64," + base64.b64encode(
            SCREENSHOT.read_bytes()
        ).decode("ascii")
        for tag in info["languages"]:
            with self.subTest(tag=tag):
                result = ocr.recognize(image, tag)
                self.assertTrue(result["ok"], result["error"])
                self.assertEqual(result["language"], tag)
                tokens = (
                    ("星轨", "探索首页", "守护者的诞生")
                    if tag == "zh-CN"
                    else ("ORBIT", "ALT+J")
                )
                self.assertTrue(any(word in result["text"].upper() for word in tokens))
        self.assertFalse(ocr.recognize(PNG_HEADER)["ok"])
        blank = ocr.recognize("data:image/jpeg;base64," + BLANK_JPEG)
        self.assertFalse(blank["ok"])
        self.assertIn("没有识别到文字", blank["error"])
