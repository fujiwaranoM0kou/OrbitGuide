"""Read-only Destiny2.GetVendors and GetVendor adapter.

https://bungie-net.github.io/multi/schema_Destiny-Responses-DestinyVendorsResponse.html
https://bungie-net.github.io/multi/schema_Destiny-Entities-Vendors-DestinyVendorSaleItemComponent.html
Only public manifest definitions are cached. All character data stays in the caller's session.
"""

from __future__ import annotations

import gzip
import json
import sys
from collections import Counter
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

if __package__:
    from .oauth_native import Problem, Reauthorize
    from .profile_data import _id, _perks, definitions, describe_item
    from .vendors import SHOP_NAMES, _iso, _timestamp, _window
else:
    from oauth_native import Problem, Reauthorize
    from profile_data import _id, _perks, definitions, describe_item
    from vendors import SHOP_NAMES, _iso, _timestamp, _window


COMPONENTS = {"components": "400,401,402,302,304,305"}
SOURCE = "https://bungie-net.github.io/multi/operation_get_Destiny2-GetVendors.html"
XUR, STRANGE_GEAR, STRANGE_OFFERS = 2190858386, 3751514131, 537912098
TESS, ADA, VANGUARD = 3361454721, 350061650, 153857624
DUST, SILVER, COIN = 2817410917, 3147280338, 800069450
ARMOR_STATS = {"生命值", "手雷", "近战", "职业", "超能", "武器"}
STATUS = {
    1: "背包已满",
    2: "货币不足",
    4: "进度不足",
    8: "尚未解锁",
    16: "已达限额",
    32: "不在购买时段",
    64: "暂不可用",
    128: "持有数量受限",
    256: "状态异常",
    512: "已有交易",
    1024: "无法出售",
    2048: "暂停交易",
    4096: "已拥有",
    8192: "仅供展示",
}


@lru_cache(maxsize=1)
def _metadata():
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    for folder in (root / "public", root / "dist", root):
        path = folder / "official-vendor-defs.json.gz"
        if path.is_file():
            with gzip.open(path, "rt", encoding="utf8") as f:
                return json.load(f)
    raise FileNotFoundError("缺少官方商店静态定义。")


def _dict(obj):
    return obj if isinstance(obj, dict) else {}


def _data(raw, key):
    component = _dict(raw.get(key))
    return {} if component.get("disabled") else _dict(component.get("data"))


def _count_owned(profile):
    counts = Counter()
    seen = set()
    for row in profile.get("items") or []:
        if not isinstance(row, dict) or not row.get("hash"):
            continue
        instance = row.get("instanceId")
        if instance and instance != "0":
            if instance in seen:
                continue
            seen.add(instance)
        quantity = row.get("quantity", 1)
        if type(quantity) is int and quantity > 0:
            counts[str(row["hash"])] += quantity
    return counts


def _period(value, rotation_end, now):
    if not value:
        return rotation_end
    try:
        refresh = _timestamp(value)
    except (ValueError, TypeError, OverflowError):
        return None
    # A Vendor's refresh does not imply Xûr is still in the Tower.
    return min(refresh, rotation_end) if refresh > now else None


def _status(vendor, sale, metadata, index):
    """saleStatus concerns an in-game purchase. apiPurchasable only covers API writes."""
    status = sale.get("saleStatus")
    flags = sale.get("augments", 0)
    flags = flags if type(flags) is int else 0
    reasons = []
    if vendor.get("canPurchase") is False:
        reasons.append("当前角色无法交易")
    if flags & 262144:
        reasons.append("已锁定")
    if flags & 8388608:
        reasons.append("不符合条件")
    # Only use version-sensitive failure indexes after matching the sale to its definition.
    entry = metadata["items"].get(index)
    if entry and entry[0] == sale["itemHash"]:
        messages = metadata["failures"]
        for failure in sale.get("failureIndexes") or []:
            if type(failure) is int and 0 <= failure < len(messages):
                label = messages[failure]
                if label and "{" not in label:
                    reasons.append(label)
    if type(status) is int and status >= 0:
        for bit, label in STATUS.items():
            if status & bit and not (bit == 8 and reasons):
                reasons.append(label)
        if status and not reasons:
            reasons.append("当前不可购买")
    if reasons:
        return False, " · ".join(dict.fromkeys(reasons))
    if type(status) is not int or status != 0:
        return None, "购买条件待确认"
    return True, "可购买" if sale.get("costs") else "可领取"


def _costs(sale):
    parts, hashes = [], set()
    for cost in sale.get("costs") or []:
        key, quantity = cost.get("itemHash"), cost.get("quantity")
        if type(key) is not int or not key or type(quantity) is not int or quantity < 0:
            return set(), "价格待确认"
        hashes.add(key)
        parts.append(f"{quantity:,} {describe_item(key)['name']}")
    return hashes, " + ".join(parts)


def _belongs(key, item, sale, costs, index, metadata):
    if key == ADA:
        return item["type"] == "着色器"
    if key == VANGUARD:
        return item["category"] == "武器"
    if key == XUR:
        # Omit ranks, quest recovery, submenus and their previews.
        entry = metadata["items"].get(index)
        if entry and entry[0] == item["hash"] and entry[1] != 0:
            return False
        return COIN in costs or item["category"] in ("装备", "武器")
    if key in (STRANGE_GEAR, STRANGE_OFFERS):
        return bool(costs) or item["type"] == "增益"
    # Eververse uses separate rotating pools. Never import the general silver archive.
    if key == TESS and not (sale.get("augments", 0) & 4096 or DUST in costs):
        return False
    return bool(costs & {DUST, SILVER})


def _parse_item(key, index, sale, vendor, details, owned, expires, now):
    item_hash = sale.get("itemHash")
    if type(item_hash) is not int or str(item_hash) not in definitions()["items"]:
        return None
    if str(sale.get("vendorItemIndex", index)) != index:
        return None
    until = _period(sale.get("overrideNextRefreshDate"), expires, now)
    if not until:
        return None
    item = describe_item(item_hash)
    currencies, price = _costs(sale)
    meta = _metadata()["vendors"][str(key)]
    if not _belongs(key, item, sale, currencies, index, meta):
        return None
    can_buy, label = _status(vendor, sale, meta, index)
    if not price and sale.get("augments", 0) & 131072:
        price = "免费"
    qty = sale.get("quantity", 1)
    if type(qty) is not int or qty < 1:
        return None
    name = item["name"] + (f" ×{qty:,}" if qty > 1 else "")
    prefix = {VANGUARD: "萨瓦拉", ADA: "艾达-1"}.get(key, "")
    if (
        item["category"] == "装备"
        and item["role"] != "通用"
        and not item["type"].startswith(item["role"])
    ):
        prefix = item["role"]
    count = owned[str(item_hash)]
    # Owning another copy does not imply the character is barred from buying this roll.
    owned_labels = {"已拥有", "已经拥有", "此帐户已购买"}
    known_owned = bool(
        count
        or (sale.get("augments", 0) & 128)
        or (sale.get("saleStatus", 0) or 0) & 4096
        or owned_labels.intersection(label.split(" · "))
    )
    row = {
        "hash": item_hash,
        "name": name,
        "tier": item["tier"],
        "type": " · ".join(s for s in (prefix, item["type"] or item["category"]) if s),
        "canPurchase": can_buy,
        "purchase": label,
        "owned": known_owned,
        "ownedCount": count,
        "expiresAt": _iso(until),
    }
    if price:
        row["cost"] = price
    if item.get("atlasId"):
        row["atlasId"] = item["atlasId"]
    icon = item.get("icon")
    if sale.get("overrideStyleItemHash"):
        icon = describe_item(sale["overrideStyleItemHash"]).get("icon", icon)
    if icon:
        row["icon"] = icon
    if item["category"] in ("武器", "装备"):
        # This is a sale index within this particular vendor, never an inventory instance ID.
        row["perks"] = _perks(details, index)
    if item["category"] == "装备":
        stats = _dict(_dict(_data(details, "stats").get(index)).get("stats"))
        result = {}
        for stat_id, field in stats.items():
            field = _dict(field)
            stat = definitions()["stats"].get(str(field.get("statHash") or stat_id))
            val = field.get("value")
            if stat in ARMOR_STATS and type(val) is int:
                result[stat] = val
        if result:
            row["stats"] = result
            row["description"] = " · ".join(f"{k} {v}" for k, v in result.items() if v)
    return row


def _read_vendor(get, base, raw, key, until, now, counts):
    vid = str(key)
    vendor = _dict(_data(raw, "vendors").get(vid))
    sales = _dict(_dict(_data(raw, "sales").get(vid)).get("saleItems"))
    details = _dict(_dict(raw.get("itemComponents")).get(vid))
    if (
        not vendor
        or vendor.get("enabled") is False
        or str(vendor.get("vendorHash", key)) != vid
    ):
        return []
    if not sales and key not in _metadata()["daily"]:
        # The single-vendor endpoint has flat sales, unlike GetVendors. Only query vendors
        # listed for this character, never poll an absent shop or enumerate the daily pools.
        try:
            one = _dict(get(f"{base}{key}/", COMPONENTS))
        except Reauthorize:
            raise
        except (Problem, OSError):
            return []
        sales = _data(one, "sales")
        vendor = {**vendor, **_data(one, "vendor")}
        details = _dict(one.get("itemComponents"))
    if (
        not sales
        or vendor.get("enabled") is False
        or str(vendor.get("vendorHash", key)) != vid
    ):
        return []
    expires = _period(vendor.get("nextRefreshDate"), until, now)
    if not expires:
        return []
    rows = []
    for index, sale in sales.items():
        try:
            row = _parse_item(
                key, str(index), _dict(sale), vendor, details, counts, expires, now
            )
        except (ValueError, TypeError, KeyError, AttributeError):
            continue
        if row:
            rows.append(row)
    return rows


def fetch_official_shops(
    get, membership_type: int, membership_id: str, character_id: str, profile: dict
) -> list[dict]:
    """Only return verified sales for the authenticated character and current rotation."""
    base = (
        f"/Destiny2/{_id(membership_type)}/Profile/{_id(membership_id)}/"
        f"Character/{_id(character_id)}/Vendors/"
    )
    now = datetime.now(UTC)
    raw = _dict(get(base, COMPONENTS))
    counts = _count_owned(profile)
    shops = []
    for shop, keys, note in (
        ("xur", (XUR, STRANGE_GEAR, STRANGE_OFFERS), "高塔集市 · 奇异硬币与玖的恩惠"),
        (
            "eververse",
            (*_metadata()["daily"], TESS),
            "每日特惠 · 仅列出角色可见的光尘与银币轮换",
        ),
        ("weekly", (VANGUARD, ADA), "高塔周选 · 萨瓦拉先锋武器和艾达-1 着色器"),
    ):
        start, end = _window(shop, now)
        if now < start:
            continue
        items = []
        groups = 0
        for key in keys:
            rows = _read_vendor(get, base, raw, key, end, now, counts)
            if rows:
                groups += 1
                items.extend(rows)
        if not items:
            continue
        if shop == "eververse":
            # An offer can be repeated across several Eververse panels.
            unique = {}
            for item in items:
                unique.setdefault((item["hash"], item.get("cost")), item)
            items = sorted(
                unique.values(), key=lambda item: "银币" in item.get("cost", "")
            )
        expires = min(_timestamp(row["expiresAt"]) for row in items)
        if expires <= datetime.now(UTC):
            continue
        if groups < len(keys) and shop != "eververse":
            note += "（仅显示已获取部分）"
        shops.append(
            {
                "id": shop,
                "name": SHOP_NAMES[shop],
                "sourceName": "Bungie 官方",
                "status": "live",
                "official": True,
                "source": SOURCE,
                "note": note,
                "asOf": _iso(now),
                "expiresAt": _iso(expires),
                "items": items,
            }
        )
    return shops
