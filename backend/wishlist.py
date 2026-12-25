"""Read-only, per-instance matching against the community DIM wishlist.

One pass uses a single revision, even during weekly updates. The matcher only
reads public resources and Bungie's item components. It never calls the network.
"""

from __future__ import annotations

from functools import lru_cache
from io import BytesIO
import json
from itertools import chain
import re
from pathlib import Path
import sys
from threading import RLock
from zipfile import ZipFile, BadZipFile

_edition = None
_manifest_base = None
_lock = RLock()


@lru_cache(maxsize=1)
def archive():
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    for folder in (root / "public", root / "dist", root):
        path = folder / "dim-rolls.zip"
        if path.is_file():
            return ZipFile(path)
    raise FileNotFoundError("DIM wishlist")


@lru_cache(maxsize=1)
def bundled_index():
    data = json.loads(archive().read("index.json"))
    return data["info"], data["sources"], {int(k): v for k, v in data["base"].items()}


def index():
    with _lock:
        info, sources, base = _edition[1] if _edition else bundled_index()
        return info, sources, base if _manifest_base is None else _manifest_base


def set_perk_pools(path):
    """Take equivalences from the same verified release as the active item names."""
    global _manifest_base
    base = None
    if path:
        try:
            data = json.loads(path.read_bytes())
            names = {int(h): row["name"] for h, row in data["plugs"].items()}
            candidates = {}
            for group in data["groups"]:
                if group["tab"] == "模组":
                    continue
                for enhanced in group.get("enhanced", ()):
                    for h in group["base"]:
                        if names[enhanced] and names[enhanced] == names[h]:
                            candidates.setdefault(enhanced, set()).add(h)
            base = {
                h: next(iter(rows)) for h, rows in candidates.items() if len(rows) == 1
            }
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            # A different Manifest must never inherit mappings by name alone.
            base = {}
    with _lock:
        _manifest_base = base


def read_edition(raw):
    """Open a verified, compiled cache in memory, leaving no file locked on Windows."""
    package = ZipFile(BytesIO(raw))
    data = json.loads(package.read("index.json"))
    # Updated wishlists do not supply their own enhanced perk equivalences.
    return package, (data["info"], data["sources"], bundled_index()[2])


def set_edition(edition):
    global _edition
    with _lock:
        _edition = edition
        recommendations.cache_clear()


@lru_cache(maxsize=128)
def recommendations(weapon):
    book = _edition[0] if _edition else archive()
    key = str(weapon) + ".json"
    if key not in book.NameToInfo:
        return ()
    return json.loads(book.read(key))


@lru_cache(maxsize=1)
def aegis():
    """Read the separate, unmodified JxP export. Empty perk fields are NOT negative votes."""
    path = Path(archive().filename).parent / "aegis/endgame.txt"
    rows = {}
    sheet = "https://docs.google.com/spreadsheets/d/1JM-0SlxVDAi-C6rGVlLxa-J1WGewEeL8Qvq4htWZHhY/"
    source = None
    for line_no, line in enumerate(path.read_text("utf-8-sig").splitlines(), 1):
        if line.startswith("//notes:"):
            tier = re.search(r"\[Tier\]: ([A-FS])\b", line)
            priority = re.search(r"\[Priority\]: (\w+)", line)
            if not tier and not priority:
                raise ValueError("Unknown Aegis rating")
            source = {
                "title": "Aegis · Endgame Analysis",
                "origin": sheet,
                "modes": ["pve"],
                "god": [],
                "tier": tier[1] if tier else None,
                "priority": priority[1] if priority else None,
            }
        elif line.startswith("dimwishlist:"):
            h, ps = line.removeprefix("dimwishlist:item=").split("&perks=")
            if not ps or not source:
                continue
            perks = [int(k) for k in ps.split(",")]
            if len(perks) >= 2:
                rows.setdefault(int(h), []).append([source, line_no, *perks])
    return rows


def _plugs(sockets, reusable):
    """Only actual, visible, enabled plugs can satisfy a recommendation."""
    for slot, socket in enumerate(sockets):
        if (
            not socket
            or not socket.get("isEnabled", True)
            or not socket.get("isVisible", True)
        ):
            continue

        active = socket.get("plugHash")
        if active:
            yield slot, active, True
        seen = {active}
        for plug in reusable.get(str(slot)) or ():
            if not plug or not plug.get("canInsert") or not plug.get("enabled"):
                continue
            h = plug.get("plugItemHash")
            if h and h not in seen:
                yield slot, h, False
                seen.add(h)


def options(sockets, reusable, equivalents):
    """Keep slot numbers. Two perks in the same socket cannot both be selected."""
    locations = {}
    for slot, h, active in _plugs(sockets, reusable):
        key = equivalents.get(h, h)
        places = locations.setdefault(key, {})
        if slot not in places or active:
            places[slot] = active
    return locations


_PARTS = {
    "固有",
    "特性",
    "特征",
    "原始特性",
    "枪管",
    "枪托",
    "发射器枪管",
    "握把",
    "把手",
    "弹匣",
    "电池",
    "瞄准镜",
    "瞄具",
    "弓弦",
    "箭矢",
    "刀片",
    "刀柄",
    "利刃",
    "刀剑格",
    "导轨",
    "弩弹",
}


def _columns(sockets, reusable, definitions, base):
    columns = {}
    for slot, h, active in _plugs(sockets, reusable):
        row = definitions.get(str(h))
        if not row or row[3].removeprefix("强化") not in _PARTS:
            continue
        columns.setdefault(slot, []).append(
            dict(hash=h, base=base.get(h, h), name=row[0], kind=row[3], active=active)
        )
    return [{"slot": slot, "plugs": plugs} for slot, plugs in columns.items()]


def _assignment(places, used=0):
    """Find a non-overlapping set of sockets, preferring currently selected perks."""
    if not places:
        return []
    best = None
    for slot, active in sorted(places[0].items(), key=lambda pair: not pair[1]):
        if not used & (1 << slot):
            rest = _assignment(places[1:], used | (1 << slot))
            if rest is not None:
                candidate = [(slot, active), *rest]
                if best is None or sum(v for _, v in candidate) > sum(
                    v for _, v in best
                ):
                    best = candidate
                if len(places[0]) == 1 or all(v for _, v in best):
                    break
    return best


def assign(places, used=0):
    result = _assignment(places, used)
    if result is not None:
        return ["active" if active else "available" for _, active in result]
    return None


def grade(item, sockets, reusable, definitions):
    rows = recommendations(item["hash"])
    endgame = aegis().get(item["hash"], ())
    _, sources, base = index()
    columns = _columns(sockets, reusable, definitions, base)
    if not rows and not endgame:
        return {"status": "unlisted", "columns": columns}
    choices = options(sockets, reusable, base)
    if not choices:
        return {"status": "incomplete", "columns": columns}
    best = {}
    negative = None
    for rule in chain(rows, endgame):
        sid, line, *perks = rule
        if not perks:
            if isinstance(sid, int) and "trash list" in sources[sid]["title"].lower():
                negative = {"source": sources[sid], "line": line}
            continue
        keys = [base.get(h, h) for h in perks]
        if len(set(keys)) != len(keys):
            continue
        matched = [choices[k] for k in keys if k in choices]
        assignment = _assignment(matched)
        if assignment is None:
            continue
        matches = dict(zip((k for k in keys if k in choices), assignment))
        statuses = [
            ("active" if matches[k][1] else "available") if k in matches else "missing"
            for k in keys
        ]
        labels = [definitions.get(str(h)) for h in perks]
        traits = [
            i for i, row in enumerate(labels) if row and row[3] in ("特性", "强化特征")
        ]
        both = len(traits) >= 2 and all(statuses[i] != "missing" for i in traits)
        exact = len(matched) == len(keys)
        is_aegis = isinstance(sid, dict)
        source = sid if is_aegis else sources[sid]
        endorsed = (
            not is_aegis or source["tier"] in ("S", "A") or source["priority"] == "high"
        )
        for mode in source["modes"] or ["any"]:
            god = mode in source["god"]
            level = (
                "god"
                if exact and god
                else "keep" if exact else "core" if both else "miss"
            )
            if not endorsed and (exact or both):
                level = "reference"
            key = (is_aegis, mode)
            rank = (
                {"god": 4, "keep": 3, "core": 2, "reference": 1, "miss": 0}[level],
                sum(statuses[i] != "missing" for i in traits),
                len(matched),
                statuses.count("active"),
                -line,
            )
            if key not in best or rank > best[key][0]:
                best[key] = (
                    rank,
                    dict(
                        list="aegis" if is_aegis else "dim",
                        mode=mode,
                        level=level,
                        source=source,
                        line=line,
                        perks=[
                            dict(
                                hash=h,
                                name=label[0] if label else f"#{h}",
                                state=state,
                                slot=(
                                    matches[keys[i]][0] if keys[i] in matches else None
                                ),
                                base=keys[i],
                            )
                            for i, (h, label, state) in enumerate(
                                zip(perks, labels, statuses)
                            )
                        ],
                    ),
                )
    examples = [
        example
        for _, example in sorted(best.values(), key=lambda pair: pair[0], reverse=True)
    ]
    status = examples[0]["level"] if examples else "miss"
    if status == "miss" and negative:
        protected = (
            not item.get("lockable")
            or item["locked"]
            or item["equipped"]
            or item["tier"] == "异域"
            or item.get("tracked")
            or item.get("quantity", 1) != 1
            or item["location"] not in ("背包", "仓库")
            or any(t in item["tags"] for t in ("大师杰作", "已塑形", "已强化"))
        )
        status = "protected" if protected else "review"
        if not columns or not base:
            status = "incomplete"
    return {
        "status": status,
        "examples": examples,
        "negative": negative,
        "columns": columns,
    }


def rate_inventory(profile, components, definitions):
    with _lock:
        _rate_inventory(profile, components, definitions)


def _rate_inventory(profile, components, definitions):
    sockets = (components.get("sockets") or {}).get("data") or {}
    reusable = (components.get("reusablePlugs") or {}).get("data")
    try:
        info, _, _ = index()
        if _manifest_base == {}:
            profile["wishlistError"] = (
                "未能读取当前静态清单的强化映射，已暂停等效匹配和可拆判断。"
            )
        for item in profile["items"]:
            if item["category"] != "武器":
                continue
            iid = item["instanceId"]
            plugs = ((reusable or {}).get(iid) or {}).get("plugs")
            row = grade(
                item,
                (sockets.get(iid) or {}).get("sockets") or [],
                plugs or {},
                definitions,
            )
            if not isinstance(plugs, dict):
                row["activeOnly"] = True
            if (
                reusable is None or (row.get("activeOnly") and row.get("negative"))
            ) and row["status"] in ("miss", "review", "protected"):
                row["status"] = "incomplete"
            item["roll"] = row
        # Exact same weapon version only. Comparing copies never creates a trash vote.
        best = {}
        strength = {"god": 2, "keep": 1}
        for item in profile["items"]:
            level = strength.get(item.get("roll", {}).get("status"), 0)
            if (
                level
                and item["instanceId"]
                and item["location"] in ("背包", "仓库", "已装备")
            ):
                score = (
                    level,
                    item["locked"],
                    item.get("light") or -1,
                )
                if item["hash"] not in best or score > best[item["hash"]][0]:
                    best[item["hash"]] = (score, item["instanceId"])
        for item in profile["items"]:
            other = best.get(item["hash"])
            row = item.get("roll")
            if (
                other
                and row
                and item["instanceId"]
                and row["status"] != "incomplete"
                and other[0][0] > strength.get(row["status"], 0)
            ):
                row["compareTo"] = other[1]
        profile["wishlist"] = {**info, "activeOnly": reusable is None}
    except (
        OSError,
        BadZipFile,
        ValueError,
        KeyError,
        IndexError,
        TypeError,
        AttributeError,
    ):
        for item in profile["items"]:
            item.pop("roll", None)
            if item.get("category") != "武器":
                continue
            iid = item["instanceId"]
            plugs = ((reusable or {}).get(iid) or {}).get("plugs")
            selected = (sockets.get(iid) or {}).get("sockets") or []
            if isinstance(selected, list) and all(
                isinstance(v, dict) for v in selected
            ):
                try:
                    item["socketColumns"] = _columns(
                        selected, plugs or {}, definitions, {}
                    )
                    item["activeOnly"] = not isinstance(plugs, dict)
                except (AttributeError, TypeError, IndexError, KeyError):
                    pass
        profile["wishlistError"] = (
            "无法读取本地 DIM 清单，已停用武器评价。请检查安装文件。"
        )
