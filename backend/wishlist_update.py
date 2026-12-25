"""Explicit public DIM updates. No account state, credentials or inventory here."""

from __future__ import annotations

from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
import threading
import time
from zipfile import BadZipFile, ZipFile, ZIP_DEFLATED

import requests

from tools.wishlist_data import DIGEST, FILE, REPO, parse

if __package__:
    from . import wishlist
else:
    import wishlist


WEEK = 7 * 86400
RETRY = 6 * 3600
MAX_BYTES = 64 * 1024 * 1024
REVISION = re.compile(r"[0-9a-f]{40}")


def _download(url, limit):
    """Only fixed HTTPS hosts. Do not attach netrc credentials or follow redirects."""
    with requests.Session() as session:
        session.trust_env = False
        with session.get(
            url, stream=True, allow_redirects=False, timeout=(8, 30)
        ) as response:
            if response.status_code != 200:
                raise requests.RequestException()
            data = bytearray()
            started = time.monotonic()
            for chunk in response.iter_content(131072):
                if len(data) + len(chunk) > limit or time.monotonic() - started > 150:
                    raise ValueError("Unexpected response size or duration")
                data.extend(chunk)
    return data


def _source(revision):
    return f"https://github.com/{REPO}/blob/{revision}/{FILE}"


def _encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def _compile(raw, revision):
    """Run the release parser, reject ambiguous rules, never combine authors' rows."""
    if not REVISION.fullmatch(revision):
        raise ValueError("Missing revision")
    bundled = wishlist.bundled_index()[0]
    rows, sources = parse(raw.decode("utf-8-sig"))
    for source in sources:
        if not source["title"] or len(source["title"]) > 512:
            raise ValueError("Unexpected source title")
        if source["origin"] and not re.fullmatch(
            r"https://github\.com/[^\\\s\"<>]{1,1024}", source["origin"]
        ):
            raise ValueError("Unexpected source URL")
    positive = negative = 0
    for weapon, group in rows.items():
        if weapon > 0xFFFFFFFF:
            raise ValueError("Invalid weapon hash")
        for sid, _, *perks in group:
            if not perks:
                if "trash list" not in sources[sid]["title"].lower():
                    raise ValueError("Unknown negative entry")
                negative += 1
            elif not 2 <= len(perks) <= 8 or not all(
                0 < p <= 0xFFFFFFFF for p in perks
            ):
                raise ValueError("Unexpected perk fields")
            else:
                positive += 1
    if positive < bundled["positive"] * 0.9 or negative > max(
        100, bundled["negative"] * 2
    ):
        raise ValueError("Unexpected change in recommendation counts")
    info = dict(
        bundled,
        revision=revision,
        source=_source(revision),
        positive=positive,
        negative=negative,
        sha256=sha256(raw).hexdigest(),
    )
    out = BytesIO()
    with ZipFile(out, "w", compression=ZIP_DEFLATED) as package:
        package.writestr("index.json", _encode(dict(info=info, sources=sources)))
        for weapon, group in rows.items():
            package.writestr(f"{weapon}.json", _encode(group))
    return out.getvalue()


def _write(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    target = NamedTemporaryFile(dir=path.parent, delete=False)
    tmp = Path(target.name)
    try:
        with target as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


class WishlistUpdate:
    """Two cache slots. Publish only by atomically replacing the metadata pointer."""

    def __init__(self, root):
        self._dir = Path(root) / "wishlist"
        self._meta = self._dir / "status.json"
        self._busy = threading.Lock()
        self._state = dict(enabled=False, checked=0, next=0, error="")
        try:
            bundled = wishlist.bundled_index()[0]
            if self._meta.exists():
                data = json.loads(self._meta.read_bytes())
                if (
                    not isinstance(data, dict)
                    or type(data.get("enabled")) is not bool
                    or not isinstance(data.get("error"), str)
                    or any(type(data.get(k)) is not int for k in ("checked", "next"))
                ):
                    raise ValueError("Invalid metadata")
                self._state["enabled"] = data.get("enabled") is True
                # A new application release has its own Manifest and trusted baseline.
                if data.get("baseline") != bundled["revision"]:
                    return
                slot = data.get("slot")
                if slot is not None:
                    if type(slot) is not int or slot not in (0, 1):
                        raise ValueError("Unexpected slot")
                    path = self._dir / f"dim-{slot}.zip"
                    if path.stat().st_size > MAX_BYTES:
                        raise ValueError("Invalid cache size")
                    raw = path.read_bytes()
                    if sha256(raw).hexdigest() != data["digest"]:
                        raise ValueError("Invalid cache")
                    edition = wishlist.read_edition(raw)
                    info = edition[1][0]
                    if not REVISION.fullmatch(info["revision"]) or info[
                        "source"
                    ] != _source(info["revision"]):
                        raise ValueError("Unexpected cache source")
                    wishlist.set_edition(edition)
                self._state = data
        except (OSError, ValueError, TypeError, BadZipFile, KeyError, RecursionError):
            self._state["error"] = "本地更新索引不可用，已回退到随应用提供的清单。"

    def _save(self, **values):
        updated = {
            **self._state,
            **values,
            "baseline": wishlist.bundled_index()[0]["revision"],
        }
        _write(self._meta, _encode(updated))
        self._state = updated

    def _snapshot(self):
        try:
            info = wishlist.index()[0]
        except (OSError, BadZipFile, ValueError, KeyError):
            return {"error": "未能读取内置 DIM 清单，请修复安装。"}
        state = self._state
        return dict(
            enabled=state["enabled"],
            checked=state["checked"],
            next=state["next"],
            error=state.get("error", ""),
            busy=self._busy.locked(),
            revision=info["revision"],
            source=info["source"],
            positive=info["positive"],
            negative=info["negative"],
            installed=state.get("slot") is not None,
        )

    def _refresh(self):
        revisions = json.loads(
            _download(
                f"https://api.github.com/repos/{REPO}/commits?path={FILE}&per_page=1",
                256 * 1024,
            )
        )
        revision = revisions[0]["sha"]
        if not REVISION.fullmatch(revision):
            raise ValueError("Unexpected revision")
        current = wishlist.index()[0]
        now = int(time.time())
        status = dict(checked=now, next=now + WEEK, error="", latest=revision)
        if revision in (current["revision"], self._state.get("latest")):
            self._save(**status)
            return
        url = f"https://raw.githubusercontent.com/{REPO}/{revision}/"
        license_text = _download(url + "LICENSE", 128 * 1024)
        if sha256(license_text).hexdigest() != DIGEST["LICENSE"]:
            raise ValueError("License changed")
        raw = _download(url + FILE, MAX_BYTES)
        if sha256(raw).hexdigest() == current["sha256"]:
            self._save(**status)
            return
        compiled = _compile(raw, revision)
        edition = wishlist.read_edition(compiled)
        slot = 0 if self._state.get("slot") != 0 else 1
        _write(self._dir / f"dim-{slot}.zip", compiled)
        self._save(**status, slot=slot, digest=sha256(compiled).hexdigest())
        wishlist.set_edition(edition)

    def _failure(self, message):
        try:
            self._save(error=message, next=int(time.time()) + RETRY)
        except (OSError, BadZipFile, ValueError, KeyError):
            self._state = dict(
                self._state, error=message, next=int(time.time()) + RETRY
            )

    def _run(self, action, enabled=None):
        if not self._busy.acquire(blocking=False):
            return self._snapshot()
        try:
            if action == "schedule":
                self._save(enabled=enabled)
            elif action == "refresh" or (
                self._state["enabled"] and time.time() >= self._state["next"]
            ):
                self._refresh()
        except requests.RequestException:
            self._failure("无法连接 GitHub，当前清单继续可用。请稍后重试。")
        except OSError:
            self._failure("无法写入更新文件，已保留现有清单。请检查磁盘空间和权限。")
        except (
            ValueError,
            TypeError,
            KeyError,
            IndexError,
            BadZipFile,
            RecursionError,
        ):
            self._failure("新清单的格式、许可或完整性检查未通过，已保留现有清单。")
        finally:
            self._busy.release()
        return self._snapshot()

    def refresh_if_due(self):
        return self._run("auto")

    def run_loop(self, stop):
        while not stop.wait(30):
            self.refresh_if_due()
            if stop.wait(270):
                break

    def rpc(self, detail):
        action = detail.get("action") if isinstance(detail, dict) else None
        if action == "state":
            return self._snapshot()
        if action == "refresh":
            return self._run(action)
        if action == "schedule" and type(detail.get("enabled")) is bool:
            return self._run(action, detail["enabled"])
        return {"error": "不支持的清单操作。"}
