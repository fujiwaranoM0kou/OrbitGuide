"""Build a compact per-edition socket index from the same snapshot as the atlas."""

from collections import defaultdict

WEAPON_INTRINSIC, WEAPON_PERKS = 3956125808, 4241085061
ARMOR_PERKS = {2518356196, 3154740035}
MODS = {590099826, 2685412949}

# The three Exotic class items expose only their initial pair in the Manifest.
# Column membership from Bungie's published tables (the strings come from the Manifest).
# https://www.bungie.net/7/zh-chs/News/article/twid-05-09-2024
COMMON = ((1476923952, 1476923953, 1476923954), (1476923955, 1476923956, 1476923957))
SPIRITS = {
    2809120022: (  # Relativism
        (3751917999, 3751917998, 3751917997, 3751917996, 3751917995),
        (3751917994, 3751917993, 3751917992, 3751917991, 3751917990),
    ),
    266021826: (  # Stoicism
        (3573490509, 3573490508, 3573490511, 3573490510, 3573490505),
        (3573490504, 3573490507, 3573490506, 3573490501, 3573490500),
    ),
    2273643087: (  # Solipsism
        (183430248, 183430255, 183430252, 183430253, 183430250),
        (183430251, 183430254, 183430249, 183430246, 183430247),
    ),
}


def build_pools(rows, db, sets, damage, roles, name, description):
    plugs, items, groups, indexes = {}, {}, [], {}
    mods = {(r["tags"][0], r["title"]) for r in rows if r["category"] == "模组"}

    def lookup(h):
        return db.get(str(h), {})

    def remember(h):
        if h not in plugs:
            plug = db[str(h)]
            entry = {"name": name(plug), "text": description(plug)}
            icon = plug["displayProperties"].get("icon", "")
            if icon.startswith("/common/destiny2_content/icons/"):
                entry["icon"] = icon.rsplit("/", 1)[1]
            plugs[h] = entry
        return h

    def add(tab, title, mode, base, enhanced=()):
        key = (tab, title, mode, tuple(base), tuple(enhanced))
        if key not in indexes:
            indexes[key] = len(groups)
            group = {
                "tab": tab,
                "title": title,
                "mode": mode,
                "base": [remember(h) for h in base],
            }
            if enhanced:
                group["enhanced"] = [remember(h) for h in enhanced]
            groups.append(group)
        return indexes[key]

    def pool(socket, field):
        if field not in socket:
            return []
        return sets[str(socket[field])]["reusablePlugItems"]

    def socket_group(category, socket, position):
        random = "randomizedPlugSetHash" in socket
        # An initial curated plug outside a randomized set must not become a possible roll.
        if random:
            options = pool(socket, "randomizedPlugSetHash")
        else:
            options = pool(socket, "reusablePlugSetHash") + socket["reusablePlugItems"]
            if socket.get("singleInitialItemHash"):
                options = [*options, {"plugItemHash": socket["singleInitialItemHash"]}]
        base, enhanced = {}, {}
        for option in options:
            if option.get("currentlyCanRoll") is False or (
                random and option.get("currentlyCanRoll") is not True
            ):
                continue
            h = option["plugItemHash"]
            it = lookup(h)
            title = name(it)
            kind = it.get("itemTypeDisplayName", "")
            ident = it.get("plug", {}).get("plugCategoryIdentifier", "")
            if (
                not title
                or "插槽" in title
                or "弃用" in kind
                or it.get("redacted")
                or it.get("blacklisted")
            ):
                continue
            if category in MODS:
                if (
                    (kind, title) not in mods
                    or ident.startswith("crafting.")
                    or ident in {"enhancements.artifice.exotic", "deprecated"}
                ):
                    continue
            elif not kind and ident not in ("armor_archetypes", "catalysts"):
                continue
            if (
                ident.startswith("v400.plugs.weapons.masterworks")
                or ident == "crafting.recipes.empty_socket"
            ):
                continue
            collection = enhanced if kind.startswith("强化") else base
            collection.setdefault(title, h)
        if not base and not enhanced:
            return None
        first = lookup(next(iter((base or enhanced).values())))
        kind = first.get("itemTypeDisplayName", "")
        ident = first.get("plug", {}).get("plugCategoryIdentifier", "")
        mode = (
            "候选"
            if random
            else ("可选" if len(base) > 1 or len(enhanced) > 1 else "固定")
        )
        if category in MODS:
            tab = "模组"
            title = "调整模组" if ".tuning." in ident else kind.removeprefix("强化")
            mode = "可装"
        elif ident == "armor_archetypes":
            tab = title = "护甲原型"
        elif category in ARMOR_PERKS:
            tab = "护甲特性"
            title = "固有特性" if kind == "固有" else kind
        elif category == WEAPON_INTRINSIC:
            tab, title = "固有与原始", "固有特性"
        elif ident == "origins":
            tab, title = "固有与原始", "原始特性"
        elif ident == "catalysts":
            tab, title = "特性", "催化"
        else:
            tab = (
                "特性" if ident == "frames" or kind in ("特性", "强化特征") else "部件"
            )
            title = f"第 {position} 列 · " + (
                "特性" if tab == "特性" else kind.removeprefix("强化")
            )
        return add(tab, title, mode, base.values(), enhanced.values())

    def edition(it):
        h = it["hash"]
        sockets = it.get("sockets", {})
        ids = []
        if h in SPIRITS:
            for i, side in enumerate(SPIRITS[h]):
                choices = COMMON[i] + side
                assert all(name(lookup(x)).endswith("之灵") for x in choices)
                ids.append(add("异域特性", f"第 {i+1} 列 · 之灵", "随机", choices))
        for category in sockets.get("socketCategories", []):
            cat = category["socketCategoryHash"]
            if cat not in ARMOR_PERKS | MODS | {WEAPON_INTRINSIC, WEAPON_PERKS}:
                continue
            if h in SPIRITS and cat == 2518356196:
                continue
            pos = 0
            for i in category["socketIndexes"]:
                socket = sockets["socketEntries"][i]
                idx = socket_group(cat, socket, pos + 1)
                if idx is not None and idx not in ids:
                    ids.append(idx)
                    pos += 1
        return {"hash": h, "groups": ids}

    # Match guardian_data's atlas keys. The unlisted definitions include real drops
    # whose collection entry belongs to a different hash.
    editions = defaultdict(list)
    for it in db.values():
        typ = it["itemType"]
        if (
            typ not in (2, 3)
            or not it.get("equippable")
            or it.get("redacted")
            or it.get("blacklisted")
        ):
            continue
        kind = it.get("itemTypeDisplayName", "")
        traits = (
            (roles[it["classType"]], kind)
            if typ == 2
            else (kind, damage.get(str(it.get("defaultDamageTypeHash")), ""))
        )
        editions[(name(it), it["inventory"]["tierTypeName"], *traits)].append(it)
    for r in rows:
        if r["category"] not in ("武器", "装备"):
            continue
        current = edition(db[r["id"][2:]])
        versions = [current]
        key = (r["title"], *r["tags"][:3])
        for it in sorted(editions[key], key=lambda v: v["index"], reverse=True):
            if it["hash"] == current["hash"]:
                continue
            alt = edition(it)
            if not it.get("collectibleHash") or not alt["groups"]:
                alt["heldOnly"] = True
            versions.append(alt)
        items[r["id"]] = versions
    return {"items": items, "groups": groups, "plugs": plugs}


def verify_pools(rows, data):
    groups = data["groups"]
    plugs = data["plugs"]
    items = data["items"]
    assert items.keys() == {r["id"] for r in rows if r["category"] in ("武器", "装备")}
    for key, versions in items.items():
        assert "a-" + str(versions[0]["hash"]) == key
        assert len({v["hash"] for v in versions}) == len(versions)
        for v in versions:
            assert all(0 <= i < len(groups) for i in v["groups"])
    for g in groups:
        assert g["title"] and (g["base"] or g.get("enhanced"))
        for ids in [g["base"], g.get("enhanced", [])]:
            assert len(set(ids)) == len(ids)
            for h in ids:
                assert plugs[str(h)]["name"] and "插槽" not in plugs[str(h)]["name"]
    print(
        len(items),
        "items,",
        sum(map(len, items.values())),
        "editions,",
        len(groups),
        "groups,",
        len(plugs),
        "plugs",
    )
