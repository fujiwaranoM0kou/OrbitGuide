"""Public Bungie GETs only. No credentials, profiles or response cache in this module."""

from __future__ import annotations

import html
import re
from datetime import UTC, datetime
from urllib.parse import urljoin, urlsplit

if __package__:
    from .official_vendors import (
        ADA,
        STRANGE_GEAR,
        STRANGE_OFFERS,
        TESS,
        VANGUARD,
        XUR,
        _costs,
        _data,
        _dict,
        _metadata,
    )
    from .profile_data import _activity, definitions, describe_item
    from .vendors import _iso, _timestamp
else:
    from official_vendors import (
        ADA,
        STRANGE_GEAR,
        STRANGE_OFFERS,
        TESS,
        VANGUARD,
        XUR,
        _costs,
        _data,
        _dict,
        _metadata,
    )
    from profile_data import _activity, definitions, describe_item
    from vendors import _iso, _timestamp


ENTITIES = {
    "season": "DestinySeasonDefinition",
    "vendor": "DestinyVendorDefinition",
    "modifier": "DestinyActivityModifierDefinition",
    "milestone": "DestinyMilestoneDefinition",
    "objective": "DestinyObjectiveDefinition",
}
VENDOR_NAMES = {
    XUR: "仄",
    STRANGE_GEAR: "奇异装备优惠",
    STRANGE_OFFERS: "更多奇异优惠",
    TESS: "泰斯 · 艾夫瑞斯",
    VANGUARD: "先锋军械库",
    ADA: "艾达-1",
    672118013: "班西-44",
    69482069: "指挥官萨瓦拉",
}
# Localization only. These are displayProperties.name lookups from the official
# zh-chs Season, SeasonPass and Artifact definitions identified in tools/world.md.
# Never choose a season if /Settings/ did not supply its hash.
SEASON_LABELS = {2758726560: "凯旋纪念碑"}
PASS_LABELS = {3258768683: "凯旋"}
ARTIFACT_LABELS = {2894222926: "好奇之器"}


def _number(value):
    return (
        int(value)
        if re.fullmatch(r"[0-9]{1,10}", str(value)) and 0 < int(value) < 2**32
        else None
    )


def _ids(values):
    return list(dict.fromkeys(n for v in values or [] if (n := _number(v))))


def _text(value, length=3000):
    if not isinstance(value, str):
        return ""
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", value)).split())[:length]


def _link(url):
    if not isinstance(url, str) or not url or "\\" in url:
        return ""
    try:
        target = urljoin("https://www.bungie.net/", url)
        parsed = urlsplit(target)
    except ValueError:
        return ""
    if parsed.scheme == "https" and parsed.netloc in {
        "www.bungie.net",
        "bungie.net",
        "help.bungie.net",
        "static01.bungie.net",
    }:
        return target
    return ""


def _time(value):
    try:
        return _iso(_timestamp(value))
    except (TypeError, ValueError, OverflowError):
        return ""


def _active(end, now):
    return not end or bool(_time(end) and _timestamp(end) > now)


def _vendor_name(key):
    if key in _metadata()["daily"]:
        return f"永恒之诗 · {key}"
    return VENDOR_NAMES.get(key) or f"商人 #{key}"


def _milestones(raw, now):
    result = []
    titles = definitions()["milestones"]
    for fallback_id, entry in _dict(raw).items():
        entry = _dict(entry)
        key = _number(entry.get("milestoneHash") or fallback_id)
        if not key or not _active(entry.get("endDate"), now):
            continue
        quests, activities = [], []
        queue = list(entry.get("activities") or [])
        for quest in entry.get("availableQuests") or []:
            item = _number(_dict(quest).get("questItemHash"))
            if item:
                quests.append(describe_item(item))
            activity = _dict(quest).get("activity")
            if activity:
                queue.append(activity)
                queue.extend(_dict(activity).get("variants") or [])
        seen = set()
        for activity in queue:
            activity = _dict(activity)
            h = _number(activity.get("activityHash"))
            if not h or h in seen:
                continue
            seen.add(h)
            info = _activity(
                h, activity.get("activityModeType"), activity.get("activityModeHash")
            )
            info["modifiers"] = _ids(activity.get("modifierHashes"))
            info["objectives"] = _ids(activity.get("challengeObjectiveHashes"))
            activities.append(info)
        vendors = _ids(
            [_dict(v).get("vendorHash") for v in entry.get("vendors") or []]
            + list(entry.get("vendorHashes") or [])
        )
        result.append(
            {
                "hash": key,
                "title": titles.get(str(key)) or f"里程碑 #{key}",
                "start": _time(entry.get("startDate")),
                "end": _time(entry.get("endDate")),
                "activities": activities,
                "quests": quests,
                "vendors": [_vendor_name(h) for h in vendors],
                "order": entry.get("order") if type(entry.get("order")) is int else 0,
            }
        )
    return sorted(result, key=lambda m: (m["order"], m["title"]))


def _content(raw):
    data = _dict(raw)
    groups = []
    for group in data.get("itemCategories") or []:
        group = _dict(group)
        items = [describe_item(h) for h in _ids(group.get("itemHashes"))]
        if items:
            groups.append({"title": _text(group.get("title")), "items": items})
    return {
        "about": _text(data.get("about")),
        "status": _text(data.get("status")),
        "tips": [_text(t) for t in data.get("tips") or [] if _text(t)],
        "groups": groups,
    }


def _public_vendors(raw, now):
    # Public vendor sales never imply that any particular character can buy an item.
    groups = []
    sellers = _data(_dict(raw), "vendors")
    sales = _data(_dict(raw), "sales")
    for key, vendor in sellers.items():
        vendor = _dict(vendor)
        h = _number(key)
        refresh = vendor.get("nextRefreshDate")
        if (
            not h
            or vendor.get("enabled") is False
            or not _active(refresh, now)
            or vendor.get("vendorHash", h) != h
        ):
            continue
        offers = _dict(_dict(sales.get(key)).get("saleItems"))
        rows = []
        for index, sale in offers.items():
            sale = _dict(sale)
            item_id = _number(sale.get("itemHash"))
            expiry = sale.get("overrideNextRefreshDate")
            if (
                not item_id
                or str(sale.get("vendorItemIndex", index)) != str(index)
                or not _active(expiry, now)
            ):
                continue
            item = describe_item(item_id)
            styled = _number(sale.get("overrideStyleItemHash"))
            if styled and (icon := describe_item(styled).get("icon")):
                item["icon"] = icon
            item["quantity"] = _number(sale.get("quantity"))
            item["cost"] = _costs(sale)[1] or "未提供价格"
            item["end"] = _time(expiry)
            rows.append(item)
        if rows:
            groups.append(
                {
                    "title": _vendor_name(h),
                    "hash": h,
                    "end": _time(refresh),
                    "items": rows,
                }
            )
    return sorted(groups, key=lambda row: row["title"])


def _manifest(raw):
    snapshot = str(definitions()["snapshot"])
    paths = _dict(_dict(raw.get("jsonWorldComponentContentPaths")).get("zh-chs"))
    path = str(paths.get("DestinyInventoryItemDefinition") or "")
    match = re.search(r"DestinyInventoryItemDefinition-([A-Fa-f0-9-]+)\.json$", path)
    return {
        "version": _text(raw.get("version")),
        "snapshot": snapshot,
        "remote": match[1] if match else "",
        "components": len(paths),
    }


def _settings(raw):
    settings = _dict(_dict(raw).get("destiny2CoreSettings"))
    season = _number(settings.get("currentSeasonHash"))
    pass_id = _number(settings.get("currentSeasonPassHash"))
    artifact = _number(settings.get("currentSeasonalArtifactHash"))
    return {
        "season": season,
        "seasonName": SEASON_LABELS.get(season),
        "artifact": artifact,
        "artifactName": ARTIFACT_LABELS.get(artifact),
        "pass": pass_id,
        "passName": PASS_LABELS.get(pass_id),
        "past": len(_ids(settings.get("pastSeasonHashes")))
        if "pastSeasonHashes" in settings
        else None,
    }


def _entity(raw):
    props = _dict(raw.get("displayProperties"))
    return {
        "title": _text(props.get("name")),
        "summary": _text(props.get("description"))
        or _text(raw.get("progressDescription")),
        "start": _time(raw.get("startDate")),
        "end": _time(raw.get("endDate")),
        "season": _number(raw.get("seasonNumber")),
    }


def fetch_world(get, action: str, arg: str | None = "") -> dict:
    """Dispatch one explicit UI request to one known official endpoint."""
    now = datetime.now(UTC)
    if action == "milestones":
        result = {"rows": _milestones(get("/Destiny2/Milestones/"), now)}
    elif action in (*ENTITIES, "content"):
        number = _number(arg)
        if number is None:
            raise ValueError("缺少有效的官方条目编号。")
        if action == "content":
            result = _content(get(f"/Destiny2/Milestones/{number}/Content/"))
        else:
            raw = _dict(get(f"/Destiny2/Manifest/{ENTITIES[action]}/{number}/"))
            result = (
                _entity(raw)
                if raw.get("hash", number) == number and not raw.get("redacted")
                else {}
            )
    elif action == "vendors":
        result = {
            "rows": _public_vendors(
                get("/Destiny2/Vendors/", {"components": "400,402"}), now
            )
        }
    elif action == "alerts":
        raw = get("/GlobalAlerts/", {"includestreaming": "false"})
        result = {
            "rows": [
                {
                    "summary": _text(r.get("AlertHtml")),
                    "url": _link(r.get("AlertLink")),
                    "time": _time(r.get("AlertTimestamp")),
                    "level": r.get("AlertLevel"),
                }
                for r in raw or []
                if isinstance(r, dict) and _text(r.get("AlertHtml"))
            ]
        }
    elif action == "news":
        raw = _dict(get("/Content/Rss/NewsArticles/0/", {"includebody": "false"}))
        result = {
            "rows": [
                {
                    "title": _text(r.get("Title")),
                    "summary": _text(r.get("Description"), 400),
                    "url": _link(r.get("Link")),
                    "time": _time(r.get("PubDate")),
                    "image": _link(r.get("ImagePath")),
                }
                for r in raw.get("NewsArticles") or []
                if isinstance(r, dict) and _text(r.get("Title"))
            ]
        }
    elif action == "manifest":
        result = _manifest(_dict(get("/Destiny2/Manifest/")))
    elif action == "settings":
        result = _settings(get("/Settings/"))
    else:
        raise ValueError("未知的官方动态类型。")
    result["retrieved"] = _iso(datetime.now(UTC))
    return result
