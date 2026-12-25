"""Native layout presets and private, account-specific diagram attachments."""

import base64
import hashlib
import os
import re
import threading
from pathlib import Path

PRESETS = ("default", "compact", "raid")
LIMIT = 5 * 1024**2


def defaults(key):
    if key == "compact":
        return dict(step=dict(scale=85, alpha=85), route=dict(enabled=False))
    if key == "raid":
        return dict(
            route=dict(scale=110), step=dict(scale=105), diagram=dict(enabled=True)
        )
    return {}


def valid(key):
    return (
        isinstance(key, str)
        and re.fullmatch(r"[a-zA-Z0-9_./-]{1,160}", key) is not None
    )


class Profiles:
    def __init__(self, raw, layout):
        self.layout = layout
        raw = raw if isinstance(raw, dict) else {}
        other = raw.get("profiles")
        if not isinstance(other, dict):
            other = {}
        self.boxes = {
            key: layout(raw if key == "default" else other.get(key, defaults(key)))
            for key in PRESETS
        }
        self.main = raw.get("preset") if raw.get("preset") in PRESETS else "default"
        routes = raw.get("bindings")
        self.routes = (
            {k: v for k, v in routes.items() if valid(k) and v in PRESETS}
            if isinstance(routes, dict)
            else {}
        )

    def choose(self, key):
        return self.routes.get(key, self.main) if valid(key) else self.main

    def data(self):
        return dict(
            **self.boxes["default"],
            profiles={k: self.boxes[k] for k in PRESETS[1:]},
            preset=self.main,
            bindings=self.routes.copy()
        )


def validate_image(data):
    if not isinstance(data, str) or len(data) > LIMIT * 4 // 3 + 96:
        raise ValueError
    header, enc = data.split(",", 1)
    payload = base64.b64decode(enc, validate=True)
    if not payload or len(payload) > LIMIT:
        raise ValueError
    if (
        header == "data:image/png;base64"
        and payload.startswith(b"\x89PNG\r\n\x1a\n")
        and payload[12:16] == b"IHDR"
    ):
        return
    if (
        header == "data:image/jpeg;base64"
        and payload.startswith(b"\xff\xd8\xff")
        and payload.endswith(b"\xff\xd9")
    ):
        return
    if (
        header == "data:image/webp;base64"
        and payload.startswith(b"RIFF")
        and payload[8:12] == b"WEBP"
    ):
        return
    raise ValueError


class Diagrams:
    def __init__(self, root):
        self.root = Path(root) / "hud-maps"
        self.lock = threading.RLock()

    def _path(self, owner, key):
        if not valid(key):
            raise ValueError
        return self.root / (
            hashlib.sha256((str(owner) + "\n" + key).encode()).hexdigest() + ".map"
        )

    def read(self, owner, key):
        if not key:
            return None
        with self.lock:
            try:
                path = self._path(owner, key)
                if not path.exists() or path.stat().st_size > LIMIT * 4 // 3 + 96:
                    return None
                data = path.read_text("ascii")
                validate_image(data)
                return data
            except (ValueError, OSError):
                return None

    def update(self, owner, key, image):
        with self.lock:
            file = self._path(owner, key)
            if image is None:
                file.unlink(missing_ok=True)
                return
            validate_image(image)
            self.root.mkdir(exist_ok=True)
            tmp = file.with_suffix(".tmp")
            tmp.write_text(image, "ascii")
            os.replace(tmp, file)
