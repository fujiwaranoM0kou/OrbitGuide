"""Join Bungie identifiers to the pinned community encounter tables.
Run after atlas generation and npm pack deepsight.gg@1.0.2026 --ignore-scripts --pack-destination build.
Only inventory ids and objective facts are used. No copied guide prose or media.
"""

import json
import gzip
import tarfile
from pathlib import Path
from collections import defaultdict

BASE = Path(__file__).resolve().parents[1]
SRC = BASE / "src/data"


def load(name):
    return json.loads(
        (BASE / "tools/guardian-cache" / f"zh-chs_{name}.json").read_bytes()
    )


def sources():
    with tarfile.open(BASE / "build/deepsight.gg-1.0.2026.tgz") as package:
        return [
            json.load(
                package.extractfile("package/Deepsight" + name + "Definition.json")
            )
            for name in ("DropTable", "Catalyst")
        ]


def facts(atlas, pools, read=load):
    ids = {str(e["hash"]): key for key, v in pools["items"].items() for e in v}
    ids.update(
        {a["id"][2:]: a["id"] for a in atlas if a["category"] in ("武器", "装备")}
    )
    items, records, objectives, stats = map(
        read, ["InventoryItem", "Record", "Objective", "Stat"]
    )

    def compact(x, keys):
        return {k: x[k] for k in keys if k in x}

    rows = {
        h: dict(
            name=v.get("displayProperties", {}).get("name", ""),
            itemType=v.get("itemType"),
            recipe=v.get("inventory", {}).get("recipeItemHash"),
            investmentStats=v.get("investmentStats", []) if h in pools["plugs"] else [],
        )
        for h, v in items.items()
        if v.get("displayProperties", {}).get("name") or h in pools["plugs"]
    }
    return dict(
        ids=ids,
        items=rows,
        records={
            k: dict(
                displayProperties=compact(
                    v.get("displayProperties", {}), ("name", "description")
                ),
                objectiveHashes=v.get("objectiveHashes", []),
            )
            for k, v in records.items()
        },
        objectives={
            k: compact(v, ("progressDescription", "completionValue"))
            for k, v in objectives.items()
            if v.get("completionValue")
        },
        stats=stats,
        plugs=list(pools["plugs"]),
        atlas=[
            compact(a, ("id", "title", "category", "tags", "details"))
            for a in atlas
            if a["category"] in ("武器", "装备")
        ],
    )


def compressed(value):
    return gzip.compress(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf8"),
        compresslevel=5,
        mtime=0,
    )


def produce(data, tables, catalysts):
    ids, items, records, objectives, stats, atlas = [
        data[k] for k in ("ids", "items", "records", "objectives", "stats", "atlas")
    ]

    def title(x):
        return x.get("displayProperties", {}).get("name", "")

    def name(h):
        return items.get(str(h), {}).get("name", "")

    patterns = defaultdict(list)
    for record_id, record in records.items():
        for h in record.get("objectiveHashes", []):
            obj = objectives.get(str(h), {})
            if (
                obj.get("progressDescription") == "模式进度"
                and obj.get("completionValue", 0) > 0
            ):
                patterns[title(record)].append(
                    (obj["completionValue"], int(record_id), h)
                )
    craft = {}
    for h in ids:
        it = items.get(h, {})
        recipe = it.get("recipe")
        if not recipe:
            continue
        matches = set(patterns[name(h)])
        choices = {v[0] for v in matches}
        craft[h] = {
            "recipe": recipe,
            "record": next(iter(matches))[1] if len(matches) == 1 else None,
            "objective": next(iter(matches))[2] if len(matches) == 1 else None,
            "count": next(iter(choices)) if len(choices) == 1 else None,
        }
    catalyst = {}
    for key, entry in catalysts.items():
        record = records.get(str(entry["record"]), {})
        if not record or not name(key):
            continue
        goals = []
        for hash_ in entry.get("primaryObjectiveHashes", []):
            goal = objectives.get(str(hash_), {})
            label = goal.get("progressDescription")
            if label and goal.get("completionValue", 0) > 0:
                goals.append([label, goal["completionValue"]])
        catalyst[key] = dict(
            title=title(record),
            record=int(entry["record"]),
            objectives=entry.get("primaryObjectiveHashes", []),
            description=record["displayProperties"].get("description", ""),
            goals=goals,
        )
    raw_stats = {}
    for key in data["plugs"]:
        vals = []
        for row in items.get(key, {}).get("investmentStats", []):
            stat = title(stats.get(str(row["statTypeHash"]), {}))
            if stat and row.get("value") and not row.get("isConditionallyActive"):
                vals.append([stat, row["value"]])
        if vals:
            raw_stats[key] = vals
    paths = json.loads((SRC / "routes.json").read_bytes())["paths"]
    routes = {}
    for p in paths:
        for h in p["hashes"]:
            table = tables.get(str(h))
            if not table:
                continue
            batches = []
            for idx, entry in enumerate([table] + table.get("encounters", [])):
                rows = []
                for key, cond in entry.get("dropTable", {}).items():
                    item = items.get(key, {})
                    if not name(key) or item.get("itemType") not in (2, 3):
                        continue
                    need = []
                    if cond.get("requiresQuest"):
                        need.append(
                            "需要任务 · "
                            + (
                                name(cond["requiresQuest"])
                                or str(cond["requiresQuest"])
                            )
                        )
                    for x in cond.get("requiresItems", []):
                        need.append("需要物品 · " + (name(x) or str(x)))
                    rows.append(
                        dict(
                            hash=int(key),
                            name=name(key),
                            armor=item["itemType"] == 2,
                            link=ids.get(key),
                            need=" · ".join(need),
                        )
                    )
                if rows:
                    props = entry.get("displayProperties", {})
                    batches.append(
                        dict(
                            title=(
                                (
                                    props.get("name")
                                    or props.get("directive")
                                    or "额外掉落"
                                )
                                if idx
                                else "活动掉落"
                            ),
                            items=rows,
                        )
                    )
            if batches:
                routes[p["key"]] = batches
                break
    # Named, dated supplemental tables. Keep later additions separate from the original pools.
    sources = {
        "equilibrium": [
            "PC Gamer · 2025-12",
            "https://www.pcgamer.com/games/fps/destiny-2-equilibrium-loot-table/",
        ],
        "desert-perpetual": [
            "Shacknews · 普通难度",
            "https://www.shacknews.com/article/145192/the-desert-perpetual-loot-table-destiny-2",
        ],
    }
    supplements = {
        "equilibrium": [
            ([1863583117, 71057630], ["臂铠", "胸部护甲", "腿部护甲"]),
            ([4062069077, 954563454, 71057630, 2873508409], ["头盔", "臂铠", "职业"]),
            (
                [
                    1685137410,
                    1085743380,
                    1863583117,
                    71057630,
                    4062069077,
                    954563454,
                    2873508409,
                ],
                ["全部"],
            ),
        ],
        "desert-perpetual": [
            ([1435808083, 688593230, 2725426834], []),
            ([1553681400], ["臂铠", "腿部护甲", "职业"]),
            ([3241217409, 1090936013], ["头盔", "胸部护甲"]),
            (
                [
                    1202007252,
                    1435808083,
                    688593230,
                    2725426834,
                    1553681400,
                    3241217409,
                    1090936013,
                ],
                ["全部"],
            ),
        ],
    }
    for p in paths:
        key = p["key"]
        if key not in supplements:
            continue
        pool = [
            a
            for a in atlas
            if a["category"] in ["装备", "武器"]
            and any(
                p["name"] in d["value"] and "史诗" not in d["value"]
                for d in a.get("details", [])
                if d["label"] == "收藏来源"
            )
        ]
        routes[key] = []
        seen = set()

        def select_row(a):
            return dict(
                hash=int(a["id"][2:]),
                name=a["title"],
                armor=a["category"] == "装备",
                link=a["id"],
                need="",
            )

        for s, (weapons, slots) in zip(p["steps"], supplements[key], strict=True):
            rows = []
            for a in pool:
                slot = (
                    "职业"
                    if a["tags"][2] in ("术士臂环", "猎人披风", "泰坦印记")
                    else a["tags"][2]
                )
                if int(a["id"][2:]) in weapons or (
                    a["category"] == "装备" and ("全部" in slots or slot in slots)
                ):
                    rows.append(select_row(a))
                    seen.add(a["id"])
            if not rows:
                continue
            routes[key].append(dict(title=s["text"], items=rows))
        extra = [select_row(a) for a in pool if a["id"] not in seen]
        if extra:
            routes[key].append(dict(title="收藏来源 · 未定位阶段", items=extra))
    result = {
        "sources": sources,
        "drops": routes,
        "catalyst": catalyst,
        "patterns": craft,
        "stats": raw_stats,
    }
    if len(routes) < 18 or len(catalyst) < 90 or len(craft) < 160:
        raise ValueError("Incomplete encounter catalog")
    print(
        {k: len(v) for k, v in result.items()},
        "named drops",
        sum(len(row["items"]) for r in routes.values() for row in r),
    )
    return result


if __name__ == "__main__":
    data = facts(
        json.loads((SRC / "atlas.json").read_bytes()),
        json.loads((SRC / "perk-pools.json").read_bytes()),
    )
    catalog = sources()
    (BASE / "tools/field-facts.json.gz").write_bytes(compressed(data))
    (BASE / "tools/field-sources.json.gz").write_bytes(compressed(catalog))
    (SRC / "field.json").write_text(
        json.dumps(produce(data, *catalog), ensure_ascii=False, separators=(",", ":"))
        + "\n",
        encoding="utf-8",
    )
