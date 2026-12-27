"""Windows OCR for an explicitly supplied image crop. No paths or network I/O."""

import asyncio
import base64
import re
import threading
from concurrent.futures import ThreadPoolExecutor

_MAX_BYTES = 8 * 1024 * 1024
_MAX_PIXELS = 8 * 1024 * 1024
_MAX_SIDE = 4096
_BUSY = threading.Lock()
_FORMATS = {"png": b"\x89PNG\r\n\x1a\n", "jpeg": b"\xff\xd8\xff"}
_LANGUAGES = {"zh": "zh-CN", "zh-cn": "zh-CN", "en": "en-US", "en-us": "en-US"}
_HAN = r"[\u3400-\u9fff]"
_UNAVAILABLE = "Windows OCR 不可用，请手动输入目标文字。"
_MISSING = "缺少所选语言的 OCR 组件，请在 Windows 语言设置中安装文字识别，或手动输入。"
_INVALID = "请选择有效的 PNG 或 JPEG 截图。"
_LARGE = "选区过大，请缩小到任务文字附近再试。"


class _CropError(ValueError):
    pass


def _decode(image):
    if not isinstance(image, str):
        raise _CropError(_INVALID)
    if len(image) > 4 * ((_MAX_BYTES + 2) // 3) + 32:
        raise _CropError(_LARGE)
    header, sep, payload = image.partition(",")
    try:
        raw = base64.b64decode(payload if sep else image, validate=True)
    except ValueError:
        raise _CropError(_INVALID) from None
    if len(raw) > _MAX_BYTES:
        raise _CropError(_LARGE)
    for kind, signature in _FORMATS.items():
        if raw.startswith(signature) and (
            not sep or header.lower() == f"data:image/{kind};base64"
        ):
            return kind, raw
    raise _CropError(_INVALID)


def _worker(action, args):
    # WebView callbacks can run in different COM apartments. Keep WinRT objects
    # in a short-lived MTA and return only plain Python data across the boundary.
    from winrt.runtime import ApartmentType, init_apartment, uninit_apartment

    init_apartment(ApartmentType.MULTI_THREADED)
    try:
        return action(*args)
    finally:
        uninit_apartment()


def _run(action, *args):
    with ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(_worker, action, args).result()


def _available():
    from winrt.windows.globalization import Language
    from winrt.windows.media.ocr import OcrEngine

    return [
        tag
        for tag in ("zh-CN", "en-US")
        if OcrEngine.is_language_supported(Language(tag))
    ]


def status():
    """Probe on demand, so missing OCR components cannot block app startup."""
    try:
        languages = _run(_available)
        error = "" if languages else _MISSING
    except Exception:
        languages, error = [], _UNAVAILABLE
    return {
        "engine": "Windows OCR",
        "available": bool(languages),
        "languages": languages,
        "error": error,
    }


def _check_size(width, height, engine_limit):
    if min(width, height) <= 0:
        raise _CropError(_INVALID)
    if (
        max(width, height) > min(_MAX_SIDE, engine_limit)
        or width * height > _MAX_PIXELS
    ):
        raise _CropError(_LARGE)


def _lines(result):
    # The Chinese recognizer routinely emits spaces between individual Hanzi.
    text = "\n".join(line.text.strip() for line in result.lines if line.text.strip())
    return re.sub(rf"(?<={_HAN})[ \t]+(?={_HAN})", "", text)


async def _read(kind, raw, language):
    from winrt.windows.globalization import Language
    from winrt.windows.graphics.imaging import (
        BitmapAlphaMode,
        BitmapDecoder,
        BitmapPixelFormat,
    )
    from winrt.windows.media.ocr import OcrEngine
    from winrt.windows.storage.streams import DataWriter, InMemoryRandomAccessStream

    available = _available()
    if not available or (language != "auto" and language not in available):
        raise _CropError(_MISSING)
    tags = available if language == "auto" else [language]
    with InMemoryRandomAccessStream() as stream:
        with DataWriter(stream) as writer:
            writer.write_bytes(raw)
            await writer.store_async()
            writer.detach_stream()
        stream.seek(0)
        codec = (
            BitmapDecoder.png_decoder_id
            if kind == "png"
            else BitmapDecoder.jpeg_decoder_id
        )
        try:
            decoder = await BitmapDecoder.create_async(codec, stream)
            _check_size(
                decoder.pixel_width, decoder.pixel_height, OcrEngine.max_image_dimension
            )
            bitmap = await decoder.get_software_bitmap_async(
                BitmapPixelFormat.BGRA8, BitmapAlphaMode.IGNORE
            )
        except OSError:
            raise _CropError(_INVALID) from None
        with bitmap:
            best = ("", "")
            for tag in tags:
                engine = OcrEngine.try_create_from_language(Language(tag))
                if engine is None:
                    continue
                text = _lines(await engine.recognize_async(bitmap))
                if text:
                    best = text, tag
                    if re.search(_HAN, text):
                        break
            return best


def _scan(kind, raw, language):
    return asyncio.run(asyncio.wait_for(_read(kind, raw, language), timeout=15))


def recognize(image, language="auto"):
    """Recognize one PNG/JPEG data URL or raw base64 crop, without retaining it."""
    failure = {"ok": False, "text": "", "language": ""}
    lang = language.lower() if isinstance(language, str) else ""
    if lang != "auto" and lang not in _LANGUAGES:
        return {**failure, "error": "请选择简体中文、英文或自动识别。"}
    if not _BUSY.acquire(blocking=False):
        return {**failure, "error": "正在识别上一张图片，请稍后再试。"}
    try:
        kind, raw = _decode(image)
        text, tag = _run(_scan, kind, raw, _LANGUAGES.get(lang, lang))
        if not text:
            return {**failure, "error": "没有识别到文字，请重新框选或手动输入。"}
        return {"ok": True, "text": text, "language": tag, "error": ""}
    except _CropError as exc:
        return {**failure, "error": str(exc)}
    except TimeoutError:
        return {**failure, "error": "识别超时，请缩小选区或手动输入。"}
    except Exception:
        # Never pass native exceptions (or user content) into UI error reports.
        return {**failure, "error": _UNAVAILABLE}
    finally:
        _BUSY.release()
