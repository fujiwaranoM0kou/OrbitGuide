"""Read-only public-definition joins for Destiny2.GetProfile and GetActivityHistory.

The caller owns authentication and HTTP errors. Persistence belongs to the encrypted account store.
Reference: https://bungie-net.github.io/multi/operation_get_Destiny2-GetProfile.html
and https://bungie-net.github.io/multi/operation_get_Destiny2-GetActivityHistory.html
"""

from __future__ import annotations

from datetime import datetime
from functools import lru_cache
import gzip
import json
import math
from pathlib import Path
import re
import sys
import time

if __package__:
    from .wishlist import rate_inventory, set_perk_pools
    from .field_progress import collect
else:
    from wishlist import rate_inventory, set_perk_pools
    from field_progress import collect

# Profile inventory and currencies, characters/inventories/progression/activities/equipment,
# instance-specific data and active perks/stats/sockets, collectible and record flags.
COMPONENTS = "100,102,103,200,201,202,204,205,206,300,302,304,305,310,800,900"
ACTIVITY_COMPONENTS = "200,204"
# Follow requests use one GetProfile generation for the active character,
# inventory ownership, progression and instance objectives.
FOLLOW_COMPONENTS = "200,201,202,204,301"
QUEST_TYPES = (12, 15, 26)
ACTIVITY_TTL = 160
ROLES = ("泰坦", "猎人", "术士", "通用")
RACES = ("人类", "觉醒者", "Exo")
AMMO = ("", "主要弹药", "特殊弹药", "重型弹药")
BUNGIE = "https://www.bungie.net"
VAULT = 138197802
POSTMASTER = 215593132
MODE_GUIDE = {
    63: "gambit",
    75: "gambit",
    84: "osiris-trials",
}


_active = None


def set_active(file):
    global _active
    set_perk_pools(Path(file).with_name("perk-pools.json") if file else None)
    _active = file
    definitions.cache_clear()


@lru_cache(maxsize=1)
def definitions():
    """Only the static, shared manifest subset is cached."""
    if _active:
        with gzip.open(_active, "rt", encoding="utf-8") as db:
            return json.load(db)
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    for directory in (root / "public", root / "dist", root):
        path = directory / "guardian-defs.json.gz"
        if path.is_file():
            with gzip.open(path, "rt", encoding="utf-8") as db:
                return json.load(db)
    raise FileNotFoundError("无法找到守护者静态定义，请修复安装或重新构建前端资源。")


def _number(x):
    return type(x) in (int, float) and math.isfinite(x)


def _int(x, default=0):
    if type(x) is int:
        return x
    if isinstance(x, str) and re.fullmatch(r"[0-9]{1,20}", x):
        return int(x)
    return default


def _id(value):
    """Only pass decimal membership and character IDs into the official URL."""
    if _int(value) <= 0 or _int(value) > 2**63 - 1:
        raise ValueError("平台、档案或角色编号无效。")
    return str(value)


def _data(container, name):
    component = container.get(name)
    if not isinstance(component, dict):
        return {}
    value = component.get("data")
    return value if isinstance(value, dict) else {}


def _instance_id(raw):
    value = str(raw.get("itemInstanceId") or "")
    return "" if value == "0" else value


def _image(path):
    if isinstance(path, str) and path.startswith("/common/"):
        return BUNGIE + path
    return ""


def _unique(values):
    return list(dict.fromkeys(v for v in values if v))


def _enum(options, index, unknown):
    n = _int(index, -1)
    return options[n] if 0 <= n < len(options) else unknown


def describe_item(item_hash: int) -> dict:
    item_hash = _int(item_hash)
    db = definitions()
    row = db["items"].get(str(item_hash))
    if row is None:
        return {
            "hash": item_hash,
            "name": f"未收录物品 #{item_hash}",
            "category": "其他",
            "tags": [],
            "slot": "",
            "tier": "",
            "type": "",
            "role": "",
        }
    title, art, typ, kind, role_code, tier, bucket, aid, element, ammo = row
    role = _enum(ROLES, role_code, "通用")
    category = {2: "装备", 3: "武器"}.get(typ, "其他")
    slot = db["buckets"].get(str(bucket), "")
    if typ == 3:
        tags = [tier, kind, element, slot, _enum(AMMO, ammo, "")]
    elif typ == 2:
        tags = [tier, role, kind, slot]
    else:
        tags = [tier, kind, slot]
    result = {
        "hash": item_hash,
        "name": title,
        "category": category,
        "tags": _unique(tags),
        "slot": slot,
        "tier": tier,
        "role": role,
        "type": kind,
    }
    if _image(art):
        result["icon"] = _image(art)
    if aid:
        result["atlasId"] = aid
    return result


def _activity(
    activity_hash, mode=0, mode_hash=0, playlist_hash=0, mode_types=None
) -> dict:
    db = definitions()
    key = _int(activity_hash)
    playlist = _int(playlist_hash)
    if not key:
        return {"hash": 0, "name": "暂无活动信息"}
    target = db["activities"].get(str(key))
    other = db["activities"].get(str(playlist))
    title, activity_type, default_mode, guide = target or (
        f"未收录活动 #{key}",
        "",
        0,
        "",
    )
    by_hash = db["modes"].get(str(mode_hash))
    code = _int(mode) or (by_hash[1] if by_hash else 0) or default_mode
    if not code:
        code = next((_int(m) for m in mode_types or () if _int(m) in MODE_GUIDE), 0)
    # A playlist may have a useful mode when the map has none. Never guess a
    # specific raid/dungeon from a mode alone, nor substitute a previous activity.
    if not code and other:
        code = other[2]
    label = db["modeTypes"].get(str(code)) or activity_type
    if code in (4, 82) and activity_type in ("突袭", "地牢"):
        label = activity_type
    if not guide and code in MODE_GUIDE and activity_type not in ("地牢", "突袭"):
        guide = MODE_GUIDE[code]
    if not guide and activity_type in ("打击", "先锋行动") and code in (0, 3, 18):
        guide = "vanguard"
    result = {"name": title, "hash": key}
    if label:
        result["mode"] = label
    if guide:
        result["guideId"] = guide
    return result


def _characters(raw):
    result = []
    for cid, char in _data(raw, "characters").items():
        if not isinstance(char, dict):
            continue
        row = {
            "id": str(cid),
            "role": _enum(ROLES[:3], char.get("classType"), "未知职业"),
            "race": _enum(RACES, char.get("raceType"), "未知种族"),
            "light": _int(char.get("light")),
            "lastPlayed": char.get("dateLastPlayed") or "",
        }
        emblem = _image(char.get("emblemPath"))
        if emblem:
            row["emblem"] = emblem
        result.append(row)
    return sorted(result, key=lambda row: row["lastPlayed"], reverse=True)


def _choose(raw, characters, requested):
    roster = [x["id"] for x in characters]
    activities = _data(raw, "characterActivities")
    if not roster:
        roster = list(activities)
    if str(requested) in roster:
        return str(requested)
    playing = [
        cid
        for cid in roster
        if _int((activities.get(cid) or {}).get("currentActivityHash"))
    ]
    if playing:
        return max(
            playing, key=lambda cid: activities[cid].get("dateActivityStarted") or ""
        )
    return roster[0] if roster else ""


def _current(raw, cid):
    data = _data(raw, "characterActivities").get(cid) or {}
    return _activity(
        data.get("currentActivityHash"),
        data.get("currentActivityModeType"),
        data.get("currentActivityModeHash"),
        data.get("currentPlaylistActivityHash"),
        data.get("currentActivityModeTypes"),
    )


def timestamp(value):
    """Bungie times are absolute. Never interpret an unzoned value as local."""
    if isinstance(value, str):
        try:
            date = datetime.fromisoformat(value)
            if date.tzinfo is not None and date.year > 1:
                return date.timestamp()
        except (ValueError, OverflowError, OSError):
            pass
    return 0


def _pending_objectives(rows, activity_hash):
    result = []
    for row in rows if isinstance(rows, list) else ():
        if (
            not isinstance(row, dict)
            or row.get("complete") is not False
            or row.get("visible", True) is not True
            or row.get("activityHash") not in (None, 0, activity_hash)
        ):
            continue
        key = _int(row.get("objectiveHash"))
        if not 0 < key <= 0xFFFFFFFF:
            continue
        objective = {"objectiveHash": key}
        for field in ("progress", "completionValue"):
            value = row.get(field)
            if type(value) is int and 0 <= value < 2**31:
                objective[field] = value
        if objective.get("progress", -1) >= objective.get("completionValue", 2**31):
            continue
        result.append(objective)
    return result


def _quest_evidence(raw, cid, activity_hash):
    """Keep all candidates. Tracking is a display flag, never a tie breaker."""
    manifest = definitions()["items"]
    evidence = []

    def append(key, source, tracked, rows):
        definition = manifest.get(str(key))
        if not definition or definition[2] not in QUEST_TYPES:
            return
        pending = _pending_objectives(rows, activity_hash)
        if pending:
            evidence.append(
                dict(itemHash=key, source=source, tracked=tracked, objectives=pending)
            )

    inventory = _data(raw, "characterInventories").get(cid)
    items = inventory.get("items") if isinstance(inventory, dict) else None
    components = raw.get("itemComponents")
    instances = _data(components, "objectives") if isinstance(components, dict) else {}
    tracked = {}
    for item in items if isinstance(items, list) else ():
        if not isinstance(item, dict):
            continue
        key = _int(item.get("itemHash"))
        if (
            _int(item.get("location")) in (2, 4)
            or _int(item.get("bucketHash")) in (VAULT, POSTMASTER)
            or _int(item.get("quantity"), 1) <= 0
        ):
            continue
        flag = bool(_int(item.get("state")) & 2)
        iid = _instance_id(item)
        if not iid:
            tracked[key] = flag
            continue
        # 301 is a profile-wide map. Only this character's carried instances
        # may select entries, never the vault, another character or a flavor stat.
        data = instances.get(iid)
        if _int(iid) > 0 and isinstance(data, dict) and not data.get("dateCompleted"):
            append(key, "ItemObjectives", flag, data.get("objectives"))

    # CharacterProgressions already scopes uninstanced objectives to this
    # character by item hash, even if inventory permissions hide tracking.
    progression = _data(raw, "characterProgressions").get(cid)
    if isinstance(progression, dict):
        goals = progression.get("uninstancedItemObjectives")
        if isinstance(goals, dict):
            for hash_key, rows in goals.items():
                key = _int(hash_key)
                if isinstance(items, list) and key not in tracked:
                    # A returned bag that contradicts ownership (including a
                    # quest in the postmaster) is stronger than a leftover goal.
                    continue
                append(key, "CharacterProgressions", tracked.get(key, False), rows)
    return evidence


def _guide_activity(raw, characters):
    """Resolve live activity independently of the character pinned in the vault."""
    entries = _data(raw, "characterActivities")
    active = [
        (timestamp(entry.get("dateActivityStarted")), cid)
        for cid, entry in entries.items()
        if isinstance(entry, dict)
        and 0 < _int(cid) < 2**63
        and 0 < _int(entry.get("currentActivityHash")) <= 0xFFFFFFFF
    ]
    if not active:
        return None
    active.sort(reverse=True)
    if len(active) > 1 and (not active[-1][0] or active[0][0] == active[1][0]):
        return None
    started, cid = active[0]
    activity = _current(raw, cid)
    activity["characterId"] = str(cid)
    if started:
        activity["startedAt"] = entries[cid]["dateActivityStarted"]
    minted = raw.get("responseMintedTimestamp")
    if isinstance(minted, str) and minted:
        activity["mintedAt"] = minted
    role = next((v["role"] for v in characters if v["id"] == cid), None)
    if role:
        activity["role"] = role
        source = timestamp(minted)
        if 0 < started <= source and -30 <= time.time() - source < ACTIVITY_TTL:
            activity["questEvidence"] = _quest_evidence(raw, cid, activity["hash"])
    return activity


def fetch_activity(
    get,
    membership_type: int,
    membership_id: str,
    character_id: str = "",
    *,
    with_guide=False,
    with_quests=False,
):
    path = f"/Destiny2/{_id(membership_type)}/Profile/{_id(membership_id)}/"
    components = (
        FOLLOW_COMPONENTS if with_quests and with_guide else ACTIVITY_COMPONENTS
    )
    raw = get(path, {"components": components})
    characters = _characters(raw)
    selected = _current(raw, _choose(raw, characters, character_id))
    if with_guide:
        return selected, _guide_activity(raw, characters)
    return selected


def _perks(components, iid):
    db = definitions()
    names = []
    for socket in (_data(components, "sockets").get(iid) or {}).get("sockets") or []:
        if (
            not isinstance(socket, dict)
            or not socket.get("isEnabled", True)
            or not socket.get("isVisible", True)
        ):
            continue
        row = db["items"].get(str(socket.get("plugHash")))
        if (
            not row
            or not row[3]
            or any(s in row[0] for s in ("插槽", "已锁定", "默认皮肤", "默认着色器"))
        ):
            continue
        typ = row[3]
        if (
            typ
            in (
                "固有",
                "特性",
                "强化特征",
                "原始特性",
                "强化原始特性",
                "护甲特性",
                "枪管",
                "枪托",
                "发射器枪管",
                "握把",
                "弹匣",
                "电池",
                "瞄准镜",
                "瞄具",
                "弓弦",
                "箭矢",
                "刀片",
                "刀剑格",
            )
            or "模组" in typ
        ):
            names.append(row[0])
    for perk in (_data(components, "perks").get(iid) or {}).get("perks") or []:
        if (
            isinstance(perk, dict)
            and perk.get("isActive", True)
            and perk.get("visible", True)
        ):
            names.append(db["perks"].get(str(perk.get("perkHash"))))
    return _unique(names)


def _loadout_sockets(components, iid):
    """Limit changes to explicitly reusable mod and weapon trait choices."""
    items = definitions()["items"]
    reusable = (_data(components, "reusablePlugs").get(iid) or {}).get("plugs") or {}
    sockets = (_data(components, "sockets").get(iid) or {}).get("sockets") or []

    def allowed(item):
        return bool(
            item
            and item[2] == 19
            and "弃用" not in item[3]
            and (
                item[3].endswith(("护甲模组", "武器模组"))
                or item[3] in ("特性", "强化特性", "特征", "强化特征")
            )
        )

    rows = []
    for slot, socket in enumerate(sockets):
        if (
            not socket
            or socket.get("isEnabled") is not True
            or socket.get("isVisible") is not True
        ):
            continue
        active = socket.get("plugHash")
        definition = items.get(str(active))
        if not allowed(definition):
            continue
        available = []
        for plug in reusable.get(str(slot), []) or []:
            h = plug.get("plugItemHash") if isinstance(plug, dict) else None
            dest = items.get(str(h))
            if (
                not allowed(dest)
                or h == active
                or plug.get("canInsert") is not True
                or plug.get("enabled") is not True
            ):
                continue
            available.append(dict(hash=h, name=dest[0]))
        rows.append(
            dict(
                slot=slot,
                hash=active,
                name=definition[0],
                kind=definition[3],
                available=available,
            )
        )
    return rows


def _item(raw, components, cid, location):
    row = describe_item(raw.get("itemHash"))
    iid = _instance_id(raw)
    state = _int(raw.get("state"))
    raw_location = _int(raw.get("location"))
    bucket = _int(raw.get("bucketHash"))
    if raw_location == 4 or bucket == POSTMASTER:
        location = "邮政"
    elif raw_location == 2 or bucket == VAULT:
        location = "仓库"
    row.update(
        instanceId=iid,
        location=location,
        characterId=cid,
        equipped=location == "已装备",
        locked=bool(state & 1),
        transferStatus=raw.get("transferStatus"),
        tracked=bool(state & 2),
        lockable=raw.get("lockable") is True,
        quest=(
            definitions()["items"].get(str(raw.get("itemHash"))) or [None, None, None]
        )[2]
        in QUEST_TYPES,
        quantity=_int(raw.get("quantity"), 1),
        stats={},
        perks=[],
    )
    for flag, label in ((4, "大师杰作"), (8, "已塑形"), (32, "已强化")):
        if state & flag:
            row["tags"].append(label)
    db = definitions()
    manifest = db["items"].get(str(row["hash"]))
    if manifest:
        row["slotCapacity"] = db["bucketCounts"].get(str(manifest[6]))
    override = db["items"].get(str(raw.get("overrideStyleItemHash")))
    if override and _image(override[1]):
        row["icon"] = _image(override[1])
    if not iid:
        return row
    instance = _data(components, "instances").get(iid) or {}
    row["canEquip"] = instance.get("canEquip")
    # Instance gear tier is nullable. Rarity, sockets and community ranks are unrelated.
    tier = instance.get("gearTier")
    if type(tier) is int and 0 <= tier <= 5 and row["category"] in ("武器", "装备"):
        row["gearTier"] = tier
    power = (instance.get("primaryStat") or {}).get("value")
    if _number(power) and row["category"] in ("武器", "装备"):
        row["light"] = power
    damage = db["damage"].get(str(instance.get("damageTypeHash")))
    if damage and row["category"] == "武器":
        effects = db["damage"].values()
        row["tags"] = _unique(
            [damage if t in effects else t for t in row["tags"]] + [damage]
        )
    stats = (_data(components, "stats").get(iid) or {}).get("stats") or {}
    for stat_key, stat in stats.items():
        if not isinstance(stat, dict):
            continue
        value = stat.get("value")
        if not _number(value):
            continue
        stat_hash = str(stat.get("statHash") or stat_key)
        key = db["stats"].get(stat_hash)
        if key:
            row["stats"][key] = value
    row["perks"] = _perks(components, iid)
    if row["category"] in ("武器", "装备"):
        choices = _loadout_sockets(components, iid)
        if choices:
            row["loadoutSockets"] = choices
    return row


def _inventory(raw):
    components = raw.get("itemComponents") or {}
    seen = set()
    rows = []

    def append_all(source, cid, location):
        for obj in (source or {}).get("items") or []:
            if not isinstance(obj, dict) or not obj.get("itemHash"):
                continue
            iid = _instance_id(obj)
            if iid and iid in seen:
                continue
            if iid:
                seen.add(iid)
            rows.append(_item(obj, components, str(cid), location))

    for field, location in (
        ("characterEquipment", "已装备"),
        ("characterInventories", "背包"),
    ):
        for cid, source in _data(raw, field).items():
            append_all(source, cid, location)
    append_all(_data(raw, "profileInventory"), "", "账号物品")
    return rows


def _inventory_warning(raw, characters, items):
    # A privacy-limited or missing component is not evidence of an empty vault.
    # An explicit empty item list is meaningful and must not trigger the warning.
    missing = []
    if not isinstance(_data(raw, "profileInventory").get("items"), list):
        missing.append("仓库")
    for component, label in (
        ("characterInventories", "角色背包与邮政"),
        ("characterEquipment", "当前装备"),
    ):
        data = _data(raw, component)
        if any(
            not isinstance((data.get(c["id"]) or {}).get("items"), list)
            for c in characters
        ):
            missing.append(label)
    components = raw.get("itemComponents") or {}
    instances = _data(components, "instances")
    stats = _data(components, "stats")
    sockets = _data(components, "sockets")
    perks = _data(components, "perks")
    for item in items:
        iid = item["instanceId"]
        if not iid or item["category"] == "其他":
            continue
        if (
            iid not in instances
            or iid not in stats
            or (iid not in sockets and iid not in perks)
        ):
            missing.append("部分装备属性或词条")
            break
    if missing:
        return (
            "、".join(missing)
            + "数据不完整。仅展示已返回的内容，请检查物品读取权限或稍后刷新。"
        )
    return ""


def _currencies(raw):
    currencies = []
    for item in _data(raw, "profileCurrencies").get("items") or []:
        if (
            not isinstance(item, dict)
            or not item.get("itemHash")
            or not _number(item.get("quantity"))
        ):
            continue
        display = describe_item(item["itemHash"])
        row = {k: display[k] for k in ("name", "hash", "icon") if k in display}
        row["quantity"] = _int(item.get("quantity"))
        currencies.append(row)
    return currencies


def _summary(raw, cid, result):
    # Only count visible records with an explicit state. Merge profiles and the selected
    # character by definition hash. A null data envelope means no access, not zero progress.
    for component, field, key, count, invisible, missing in (
        ("Collectibles", "collectibles", "collections", "obtained", 4, 1),
        ("Records", "records", "records", "completed", 16, 4),
    ):
        profile = _data(raw, "profile" + component)
        character = _data(raw, "character" + component).get(cid) or {}
        if not any(isinstance(x.get(field), dict) for x in (profile, character)):
            continue
        entries = {**(profile.get(field) or {}), **(character.get(field) or {})}
        flags = [
            r["state"]
            for r in entries.values()
            if isinstance(r, dict)
            and isinstance(r.get("state"), int)
            and not r["state"] & invisible
        ]
        result[key] = {
            count: sum(1 for state in flags if not state & missing),
            "total": len(flags),
        }
        score = profile.get("activeScore", profile.get("score"))
        if field == "records" and _number(score):
            result[key]["score"] = score


def _milestones(raw, cid):
    entries = (_data(raw, "characterProgressions").get(cid) or {}).get(
        "milestones"
    ) or {}
    table = definitions()["milestones"]
    rows = []
    for key, data in entries.items():
        if not isinstance(data, dict):
            continue
        h = _int(data.get("milestoneHash") or key)
        if not h:
            continue
        row = {"hash": h, "name": table.get(str(h)) or f"里程碑 #{h}"}
        if data.get("endDate"):
            row["endsAt"] = data["endDate"]
        rows.append(row)
    return sorted(rows, key=lambda r: r.get("endsAt", "Z"))


def fetch_profile(
    get,
    membership_type: int,
    membership_id: str,
    character_id: str = "",
    *,
    with_quests=True,
) -> dict:
    path = f"/Destiny2/{_id(membership_type)}/Profile/{_id(membership_id)}/"
    raw = get(path, {"components": COMPONENTS + ",301" if with_quests else COMPONENTS})
    characters = _characters(raw)
    cid = _choose(raw, characters, character_id)
    result = {
        "characters": characters,
        "characterId": cid,
        "activity": _current(raw, cid),
        "guideActivity": _guide_activity(raw, characters) if with_quests else None,
        "items": _inventory(raw),
        "currencies": _currencies(raw),
        "milestones": _milestones(raw, cid),
    }
    if isinstance(_data(raw, "profileInventory").get("items"), list):
        result["vaultUsed"] = sum(i["location"] == "仓库" for i in result["items"])
        result["vaultCapacity"] = definitions()["bucketCounts"].get(str(VAULT))
    equipped = {
        i["instanceId"]: i["name"] for i in result["items"] if i.get("instanceId")
    }
    slots = (_data(raw, "characterLoadouts").get(cid) or {}).get("loadouts") or []
    result["loadouts"] = []
    result["emptyLoadouts"] = []
    result["fieldProgress"] = collect(raw, cid)
    versions = _data(raw, "profile").get("versionsOwned")
    if type(versions) is int and versions >= 0:
        result["versionsOwned"] = versions
    for index, slot in enumerate(slots):
        if not isinstance(slot, dict) or not isinstance(slot.get("items"), list):
            continue
        entries = slot["items"]
        if not entries or all(
            isinstance(v, dict)
            and str(v.get("itemInstanceId")) == "0"
            and not any(v.get("plugItemHashes") or [])
            for v in entries
        ):
            result["emptyLoadouts"].append(index)
            continue
        ids = [
            str(i.get("itemInstanceId") or "") for i in entries if isinstance(i, dict)
        ]
        valid = [i for i in ids if i.isdigit() and int(i) > 0]
        if valid:
            result["loadouts"].append(
                {
                    "index": index,
                    "itemIds": valid,
                    # Keep item and socket positions, including zeroes, unknown
                    # hashes and repeated plugs. The names below are for display.
                    "slotItems": [
                        {
                            "itemInstanceId": str(i.get("itemInstanceId", "")),
                            "plugItemHashes": list(i.get("plugItemHashes") or []),
                        }
                        if isinstance(i, dict)
                        else None
                        for i in entries
                    ],
                    "plugs": _unique(
                        [
                            row[0]
                            for i in entries
                            if isinstance(i, dict)
                            for h in (i.get("plugItemHashes") or [])
                            if h
                            and (row := definitions()["items"].get(str(h)))
                            and (
                                "模组" in row[3]
                                or row[3].endswith(
                                    ("星相", "碎片", "技能", "手雷", "超能")
                                )
                            )
                        ]
                    ),
                    "items": [equipped.get(i, "未识别的物品 " + i) for i in valid],
                }
            )
    if raw.get("responseMintedTimestamp"):
        result["updatedAt"] = raw["responseMintedTimestamp"]
    rate_inventory(result, raw.get("itemComponents") or {}, definitions()["items"])
    warning = _inventory_warning(raw, characters, result["items"])
    if warning:
        result["inventoryWarning"] = warning
    _summary(raw, cid, result)
    return result


def fetch_history(
    get, membership_type: int, membership_id: str, character_id: str
) -> list:
    path = (
        f"/Destiny2/{_id(membership_type)}/Account/{_id(membership_id)}"
        f"/Character/{_id(character_id)}/Stats/Activities/"
    )
    raw = get(path, {"count": 25, "page": 0, "mode": 0})
    history = []
    for entry in raw.get("activities") or []:
        details = entry.get("activityDetails") or {}
        ref = details.get("referenceId") or details.get("directorActivityHash")
        row = _activity(
            ref,
            details.get("mode"),
            playlist_hash=details.get("directorActivityHash"),
            mode_types=details.get("modes"),
        )
        row["instanceId"] = str(details.get("instanceId") or "")
        row["playedAt"] = entry.get("period") or ""
        values = entry.get("values") or {}
        for stat, key in (
            ("kills", "kills"),
            ("deaths", "deaths"),
            ("assists", "assists"),
            ("activityDurationSeconds", "duration"),
            ("completed", "completed"),
        ):
            value = ((values.get(stat) or {}).get("basic") or {}).get("value")
            if _number(value):
                row[key] = bool(value) if stat == "completed" else value
        history.append(row)
    return history
