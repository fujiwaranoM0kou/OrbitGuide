"""Native layout presets and private, account-specific diagram attachments."""

import base64
import hashlib
import os
import re
import threading
from pathlib import Path

PRESETS = ("default", "compact", "raid")
LIMIT = 5 * 1024**2
DOCKS = ("right", "left", "split")


def duties(raw):
    """Only short user-entered text, stored with the individual player's prefs."""
    if not isinstance(raw, dict):
        return {}
    return {
        key: v
        for key, v in raw.items()
        if valid(key) and isinstance(v, str) and v.strip() and len(v) <= 60
    }


def placements(work, factor, sizes, boxes, dock, editing):
    """Work area in screen pixels. Two vertical lanes, preserving dragged positions."""
    left, top, right, bottom = work
    dims = {
        name: (
            round(width * factor * boxes[name]["scale"] / 100),
            round(
                (height * boxes[name]["scale"] / 100 + (40 if editing else 0)) * factor
            ),
        )
        for name, (width, height) in sizes.items()
    }
    gap = round(9 * factor)
    margin = round(20 * factor)
    lanes = [["route", "step"], ["diagram"]]
    # Fit the tactics panel in the chosen column or the other column if space is short.
    heights = [sum(dims[k][1] + gap for k in lane) for lane in lanes]
    side = 1 if dock == "split" else 0
    if (
        heights[side] + dims["tactic"][1] > bottom - top - 2 * margin
        and heights[1 - side] < heights[side]
    ):
        side = 1 - side
    lanes[side].append("tactic")
    pos = {}
    for i, lane in enumerate(lanes):
        total = sum(dims[k][1] for k in lane) + (len(lane) - 1) * gap
        y = top + max(0, min(round(52 * factor), (bottom - top - total) // 2))
        for name in lane:
            w, h = dims[name]
            x = left + margin if i == int(dock != "left") else right - margin - w
            b = boxes[name]
            if b["x"] is not None and b["y"] is not None:
                x, ty = b["x"], b["y"]
            else:
                ty = y
            pos[name] = (
                max(left, min(x, right - w)),
                max(top, min(ty, bottom - h)),
                w,
                h,
            )
            y += h + gap
    return pos


def defaults(key):
    if key == "compact":
        return dict(
            step=dict(scale=85, alpha=85),
            route=dict(enabled=False),
            tactic=dict(enabled=False),
        )
    if key == "raid":
        return dict(
            route=dict(scale=110),
            step=dict(scale=105),
            diagram=dict(enabled=True),
            tactic=dict(enabled=True),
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
        if isinstance(other.get("raid"), dict) and "tactic" not in other["raid"]:
            self.boxes["raid"]["tactic"]["enabled"] = True
        docks = raw.get("docks")
        self.docks = {
            key: (
                docks.get(key)
                if isinstance(docks, dict) and docks.get(key) in DOCKS
                else "right"
            )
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
            bindings=self.routes.copy(),
            docks=self.docks.copy()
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


DIAGRAM_LOCK = threading.RLock()


class Diagrams:
    def __init__(self, root):
        self.root = Path(root) / "hud-maps"
        self.lock = DIAGRAM_LOCK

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
