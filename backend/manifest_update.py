"""Opt-in, local rebuilding of the atlas, perk pools and Guardian definitions.

The public manifest returns immutable component URLs. A check downloads only
that metadata. An update reuses verified components with unchanged URLs.
The pointer is committed last. Each running process pins its startup release.
"""

from __future__ import annotations

from datetime import UTC, datetime
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory
import threading
import time
from uuid import uuid4

import requests

from tools import atlas, guardian_data, field_data
from tools.perk_data import verify_pools

HOST = "https://www.bungie.net"
MANIFEST = "/Platform/Destiny2/Manifest/"
BUNDLED_VERSION = "245114.26.10.13.2000-1-bnet.66137"
UUID = r"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"
VERSION = r"[a-zA-Z0-9._-]{1,120}"
FILES = (
    "atlas.json",
    "perk-pools.json",
    "guardian-defs.json.gz",
    "field-facts.json.gz",
)
CHUNK = 256 * 1024
MB = 1024 * 1024
TABLES = {
    ("en" if key == "en" else "zh-chs", table): key
    for key, table in atlas.COMPONENTS.items()
}
TABLES.update(
    {
        ("zh-chs", "ActivityMode"): None,
        ("zh-chs", "Activity"): None,
        ("en", "Activity"): None,
        ("zh-chs", "ActivityType"): None,
        ("zh-chs", "Milestone"): None,
        ("zh-chs", "Record"): None,
        ("zh-chs", "Objective"): None,
    }
)


def _now():
    return datetime.now(UTC).isoformat(timespec="seconds")


def _json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def _digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class UpdateError(Exception):
    """Only static, non-sensitive messages from this type are shown in the UI."""


def _parse_metadata(data):
    if data.get("ErrorCode") != 1:
        raise UpdateError("Bungie 暂时无法提供静态清单。")
    raw = data["Response"]
    version = raw["version"]
    if not re.fullmatch(VERSION, version):
        raise UpdateError("Bungie 清单版本格式无法识别。")
    paths = {}
    for lang, table in TABLES:
        name = f"Destiny{table}Definition"
        part = raw["jsonWorldComponentContentPaths"][lang][name]
        match = re.fullmatch(
            rf"/common/destiny2_content/json/{lang}/{name}-({UUID})\.json", part
        )
        if not match:
            raise UpdateError("清单组件地址异常，已停止下载。")
        paths[lang, table] = part
        if (lang, table) == ("zh-chs", "InventoryItem"):
            snapshot = match[1]
    return version, snapshot, paths


def _compile(cache, output, snapshot, progress):
    """Build exclusively from files belonging to this manifest response."""
    for (lang, table), alias in TABLES.items():
        src = cache / f"{lang}_{table}.json"
        if not src.is_file():
            raise UpdateError("清单组件缺失，已保留原数据。")
        if alias:
            try:
                os.link(src, cache / f"{alias}.json")
            except OSError:
                shutil.copyfile(src, cache / f"{alias}.json")

    progress(phase="构建图鉴与词条池", progress=75)
    rows, pools = atlas.build(cache)
    (output / FILES[0]).write_bytes(_json(rows))
    (output / FILES[1]).write_bytes(_json(pools))
    progress(phase="关联掉落与催化进度", progress=80)
    facts = field_data.facts(
        rows,
        pools,
        lambda name: json.loads((cache / f"zh-chs_{name}.json").read_bytes()),
    )
    (output / FILES[3]).write_bytes(field_data.compressed(facts))
    del pools, facts
    progress(phase="关联角色与活动定义", progress=85)
    db = guardian_data.build(cache, snapshot=snapshot, atlas_rows=rows, offline=True)
    (output / FILES[2]).write_bytes(gzip.compress(_json(db), mtime=0))
    del rows, db
    progress(phase="校验图鉴、词条池和角色定义", progress=95)
    _validate(output, snapshot)


def _validate(output, snapshot):
    rows = json.loads((output / FILES[0]).read_bytes())
    pools = json.loads((output / FILES[1]).read_bytes())
    with gzip.open(output / FILES[2], "rb") as stream:
        db = json.load(stream)
    atlas.verify(rows)
    verify_pools(rows, pools)
    minimum = {
        "items": 30000,
        "activities": 3000,
        "buckets": 30,
        "perks": 3000,
        "milestones": 15,
        "stats": 45,
        "modes": 50,
        "modeTypes": 50,
        "damage": 6,
        "bucketCounts": 15,
    }
    if (
        db["snapshot"] != snapshot
        or any(len(db[key]) < n for key, n in minimum.items())
        or not db["bucketCounts"].get("138197802")
        or len(rows) < 4800
        or not all(p["text"] for p in pools["plugs"].values())
    ):
        raise UpdateError("生成的数据不完整，已保留原数据。")
    atlas_ids = {r["id"] for r in rows}
    editions = {
        item: {e["hash"] for e in variants} for item, variants in pools["items"].items()
    }
    for key, item in db["items"].items():
        if len(item) != 10 or not item[0]:
            raise UpdateError("物品定义格式已改变，已保留原数据。")
        link = item[7]
        if link and (
            link not in atlas_ids
            or (link in editions and int(key) not in editions[link])
        ):
            raise UpdateError("物品与图鉴版本对应关系不完整，已保留原数据。")


def _open_installed(root):
    """Never follow a user-controlled path from the release pointer."""
    try:
        pointer = root / "active.json"
        if pointer.stat().st_size > 8192:
            return None
        info = json.loads(pointer.read_bytes())
        folder = info["folder"]
        if not (
            info["schema"] == 1
            and re.fullmatch(VERSION, info["version"])
            and re.fullmatch(UUID, info["snapshot"])
            and re.fullmatch(r"[0-9a-f]{32}", folder)
            and isinstance(info["updatedAt"], str)
        ):
            return None
        release = root / folder
        if release.resolve().parent != root.resolve():
            return None
        for name in (FILES if "field-facts.json.gz" in info["hashes"] else FILES[:3]):
            f = release / name
            if (
                f.resolve().parent != release.resolve()
                or not 0 < f.stat().st_size <= 64 * MB
                or _digest(f) != info["hashes"][name]
            ):
                return None
        return info
    except (OSError, KeyError, ValueError, TypeError, RuntimeError):
        return None


class ManifestUpdate:
    def __init__(self, home: Path):
        self.root = Path(home) / "manifest"
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._worker = None
        info = _open_installed(self.root)
        self._legacy = bool(info and FILES[-1] not in info["hashes"])
        self._release = self.root / info["folder"] if info else None
        self._state = dict(
            busy=False,
            phase="使用已校验的本地数据" if info else "使用内置数据",
            progress=0,
            current=info["version"] if info else BUNDLED_VERSION,
            snapshot=info["snapshot"] if info else atlas.VERSION,
            active=bool(info),
            latest="",
            latestSnapshot="",
            available=False,
            error="",
            checkedAt="",
            updatedAt=info["updatedAt"] if info else "",
            files=0,
            total=len(TABLES),
            bytes=0,
            reused=0,
            restartRequired=False,
        )

    def path(self, name):
        return (
            self._release / name
            if self._release
            and name in FILES
            and not (name == FILES[-1] and self._legacy)
            else None
        )

    def status(self):
        with self._lock:
            return self._state.copy()

    def _set(self, **values):
        with self._lock:
            self._state.update(values)

    def check(self):
        return self._start(False)

    def update(self):
        return self._start(True)

    def cancel(self):
        self._stop.set()
        return self.status()

    def _start(self, install):
        with self._lock:
            if self._state["busy"]:
                return self._state.copy()
            self._stop.clear()
            self._state.update(
                busy=True,
                progress=0,
                phase="获取 Bungie 静态清单",
                error="",
                files=0,
                bytes=0,
                reused=0,
            )
            self._worker = threading.Thread(
                target=self._run, args=(install,), daemon=True, name="Manifest update"
            )
            self._worker.start()
            return self._state.copy()

    def _cancelled(self):
        if self._stop.is_set():
            raise UpdateError("已取消，原数据保持不变。")

    def _chunks(self, session, path, limit):
        self._cancelled()
        with session.get(
            HOST + path, stream=True, allow_redirects=False, timeout=(8, 45)
        ) as response:
            if response.status_code != 200:
                raise UpdateError("无法获取 Bungie 静态数据，请稍后重试。")
            size = 0
            started = time.monotonic()
            for chunk in response.iter_content(CHUNK):
                self._cancelled()
                size += len(chunk)
                if size > limit or time.monotonic() - started > 600:
                    raise UpdateError("组件过大或下载超时，已停止本次更新。")
                yield chunk

    def _run(self, install):
        error = ""
        try:
            with requests.Session() as session:
                session.trust_env = False
                data = json.loads(b"".join(self._chunks(session, MANIFEST, 2 * MB)))
                version, snapshot, paths = _parse_metadata(data)
                state = self.status()
                changed = (
                    self._legacy
                    or snapshot != state["snapshot"]
                    or version != state["current"]
                )
                self._set(
                    latest=version,
                    latestSnapshot=snapshot,
                    checkedAt=_now(),
                    available=changed,
                    progress=3,
                )
                if changed and install:
                    self._install(session, version, snapshot, paths)
                else:
                    self._set(
                        progress=100,
                        phase="有新版静态数据" if changed else "已是最新版本",
                    )
        except UpdateError as exc:
            error = str(exc)
        except requests.RequestException:
            error = "无法连接 Bungie，已保留原数据。请检查网络后重试。"
        except OSError:
            error = "无法写入或读取静态数据，请检查磁盘空间与权限。"
        except MemoryError:
            error = "构建所需内存不足，已保留原数据。"
        except Exception:
            error = "清单格式或数据关联校验失败，已保留原数据。"
        finally:
            if error:
                self._set(error=error, phase="未更换数据")
            self._set(busy=False)

    def _component(self, session, part, target, saved):
        """Reuse only a complete cache entry for the exact official URL."""
        packed = saved / (target.name + ".gz")
        info = saved / (target.name + ".meta")
        limit = (320 if "InventoryItem" in target.name else 64) * MB
        try:
            meta = json.loads(info.read_bytes())
            if meta["path"] == part and _digest(packed) == meta["sha256"]:
                with gzip.open(packed, "rb") as src, target.open("wb") as dest:
                    while block := src.read(CHUNK):
                        self._cancelled()
                        if dest.tell() + len(block) > limit:
                            raise ValueError()
                        dest.write(block)
                return True
        except (KeyError, TypeError, ValueError, OSError, EOFError):
            pass

        # Interrupted downloads have no valid metadata. Completed earlier tables
        # remain reusable on retry, even if a later component or build fails.
        temp = target.with_suffix(".gz")
        with target.open("wb") as raw, gzip.open(temp, "wb", compresslevel=1) as out:
            for block in self._chunks(session, part, limit):
                raw.write(block)
                out.write(block)
                with self._lock:
                    self._state["bytes"] += len(block)
        with target.open("rb") as raw:
            if not raw.read(64).removeprefix(b"\xef\xbb\xbf").lstrip().startswith(b"{"):
                raise UpdateError("收到的组件不是有效的定义表。")
            raw.seek(max(0, target.stat().st_size - 64))
            if not raw.read().rstrip().endswith(b"}"):
                raise UpdateError("组件下载不完整，已保留原数据。")
        temp.replace(packed)
        info.write_bytes(_json({"path": part, "sha256": _digest(packed)}))
        return False

    def _install(self, session, version, snapshot, paths):
        saved = self.root / "components"
        saved.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=self.root, prefix="stage-") as tmp:
            cache = Path(tmp)
            output = cache / "release"
            output.mkdir()
            reused = 0
            for i, ((lang, table), part) in enumerate(paths.items(), 1):
                self._set(phase=f"同步 {lang} · {table}")
                target = cache / f"{lang}_{table}.json"
                reused += int(self._component(session, part, target, saved))
                self._set(files=i, reused=reused, progress=3 + i * 70 // len(paths))
            self._cancelled()
            try:
                _compile(cache, output, snapshot, self._set)
            except json.JSONDecodeError:
                # A structurally broken response must not poison future retries.
                for lang, table in TABLES:
                    (saved / f"{lang}_{table}.json.meta").unlink(missing_ok=True)
                raise
            self._cancelled()
            uid = uuid4().hex
            info = dict(
                schema=1,
                version=version,
                snapshot=snapshot,
                folder=uid,
                updatedAt=_now(),
                hashes={name: _digest(output / name) for name in FILES},
            )
            pointer = cache / "active.json"
            with pointer.open("wb") as f:
                f.write(_json(info))
                f.flush()
                os.fsync(f.fileno())
            output.replace(self.root / uid)
            pointer.replace(self.root / "active.json")
            self._set(
                current=version,
                snapshot=snapshot,
                available=False,
                updatedAt=info["updatedAt"],
                progress=100,
                restartRequired=True,
                phase="校验完成，重启应用后生效",
            )
