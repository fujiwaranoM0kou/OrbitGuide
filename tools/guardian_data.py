"""Slim Bungie manifest snapshot shared by personal profile and vendor readers.

python -B tools/guardian_data.py                     # downloads only public static definitions
python -B tools/guardian_data.py --cache tools/guardian-cache
Build after atlas.py so IDs for the guidebook can be resolved. See atlas.md for attribution.
"""

from __future__ import annotations

import argparse
import gzip
import json
from collections import Counter
from pathlib import Path
import re
from tempfile import TemporaryDirectory

import requests

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = "e677f6ea-2a1e-48d4-a8c8-700a39a62585"
CDN = "https://www.bungie.net/common/destiny2_content/json"
OUTPUT = ROOT / "public/guardian-defs.json.gz"

# Explicit English titles are joined with the Chinese manifest by hash.
# We remove only documented difficulty suffixes. A raid/dungeon mode alone is ambiguous.
GUIDES = {
    "Vault of Glass": "vault-of-glass",
    "Prophecy": "prophecy",
    "Grasp of Avarice": "grasp-of-avarice",
    "Deep Stone Crypt": "deep-stone-crypt",
    "Root of Nightmares": "root-nightmares",
    "Spire of the Watcher": "spire-watcher",
    "The Shattered Throne": "shattered-throne",
    "The Whisper": "whisper",
    "The Ritual": "witch-ritual",
    "Desperate Measures": "lightfall-calus",
    "A Guardian Rises": "new-light",
    "Last Wish": "last-wish",
    "King's Fall": "kings-fall",
    "Vow of the Disciple": "vow-of-disciple",
    "Crota's End": "crotas-end",
    "Garden of Salvation": "garden-of-salvation",
    "Salvation's Edge": "salvations-edge",
    "The Desert Perpetual": "desert-perpetual",
    "Duality": "duality",
    "Pit of Heresy": "pit-of-heresy",
    "Ghosts of the Deep": "ghosts-of-the-deep",
    "Warlord's Ruin": "warlords-ruin",
    "Vesper's Host": "vespers-host",
    "Sundered Doctrine": "sundered-doctrine",
    "Equilibrium": "equilibrium",
    "The Glassway": "glassway",
    "The Lightblade": "lightblade",
    "The Insight Terminus": "insight-terminus",
    "Zero Hour": "zero-hour",
    "Trials of Osiris": "osiris-trials",
    "Gambit": "gambit",
}
ROLES = ("泰坦", "猎人", "术士", "通用")


def name(obj):
    return re.sub(
        r"[\ue000-\uf8ff]", "", obj.get("displayProperties", {}).get("name", "")
    ).strip()


def build(cache, *, snapshot=SNAPSHOT, atlas_rows=None, offline=False):
    def read(table, lang="zh-chs"):
        path = cache / f"{lang}_{table}.json"
        if not path.exists():
            if offline:
                raise FileNotFoundError(path.name)
            url = f"{CDN}/{lang}/Destiny{table}Definition-{snapshot}.json"
            with requests.get(url, stream=True, timeout=60) as resp:
                resp.raise_for_status()
                with path.with_suffix(".tmp").open("wb") as f:
                    for part in resp.iter_content(262144):
                        f.write(part)
            path.with_suffix(".tmp").replace(path)
        with path.open(encoding="utf-8-sig") as f:
            return json.load(f)

    def names(table):
        return {k: name(v) for k, v in read(table).items() if name(v)}

    modes = read("ActivityMode")
    activities = read("Activity")
    english = read("Activity", "en")
    types = names("ActivityType")
    out = {
        "snapshot": snapshot,
        "buckets": names("InventoryBucket"),
        "bucketCounts": {
            k: v["itemCount"]
            for k, v in read("InventoryBucket").items()
            if v.get("enabled") and v.get("itemCount", 0) > 0
        },
        "stats": names("Stat"),
        "perks": names("SandboxPerk"),
        "milestones": names("Milestone"),
        "modes": {k: [name(v), v.get("modeType", 0)] for k, v in modes.items()},
        "modeTypes": {
            str(v["modeType"]): name(v) for v in modes.values() if v.get("modeType")
        },
        "damage": {
            k: name(v).removesuffix("伤害") for k, v in read("DamageType").items()
        },
        "activities": {},
        "items": {},
    }
    known_guides = {
        g.get("topic")
        for file in ["articles", "videos"]
        for g in json.loads((ROOT / ("src/data/" + file + ".json")).read_text("utf-8"))
    }
    for key, row in activities.items():
        if row.get("redacted") or not name(row) or name(row) == "机密":
            continue
        english_name = name(english.get(key, {})).split(": ", 1)[0]
        base = re.sub(r" \((?:Heroic|Expert)\)$", "", english_name)
        guide = GUIDES.get(base, "")
        if guide and guide not in known_guides:
            raise ValueError(f"Missing guide: {guide}")
        out["activities"][key] = [
            name(row),
            types.get(str(row.get("activityTypeHash")), ""),
            row.get("directActivityModeType") or 0,
            guide,
        ]
    counts = Counter(x[3] for x in out["activities"].values() if x[3])
    print("Exact title guide links", dict(counts))
    assert set(GUIDES.values()) <= set(counts)
    atlas = (
        atlas_rows
        if atlas_rows is not None
        else json.loads((ROOT / "src/data/atlas.json").read_text("utf-8"))
    )
    by_key = {}
    ids = {r["id"] for r in atlas}
    for r in atlas:
        if r["category"] in ("武器", "装备"):
            by_key[(r["title"], *r["tags"][:3])] = r["id"]

    for key, row in read("InventoryItem").items():
        title = name(row)
        if not title or row.get("redacted"):
            continue
        inv = row.get("inventory", {})
        slot = inv.get("bucketTypeHash", 0)
        tier = inv.get("tierTypeName", "")
        kind = row.get("itemTypeDisplayName", "")
        typ = row["itemType"]
        role = row.get("classType", 3)
        element = out["damage"].get(str(row.get("defaultDamageTypeHash")), "")
        aid = f"a-{key}"
        if aid not in ids:
            if typ == 2:
                aid = by_key.get((title, tier, ROLES[role], kind), "")
            elif typ == 3:
                aid = by_key.get((title, tier, kind, element), "")
            else:
                aid = ""
        art = row["displayProperties"].get("icon", "")
        ammo = row.get("equippingBlock", {}).get("ammoType", 0)
        out["items"][key] = [
            title,
            art,
            typ,
            kind,
            role,
            tier,
            slot,
            aid,
            element,
            ammo,
        ]
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cache", type=Path, help="Optional component cache for the pinned version"
    )
    args = parser.parse_args()
    with TemporaryDirectory(dir=ROOT / "tools", prefix="guardian-") as tmp:
        cache = args.cache or Path(tmp)
        cache.mkdir(exist_ok=True, parents=True)
        db = build(cache)
        packed = gzip.compress(
            json.dumps(db, separators=(",", ":"), ensure_ascii=False).encode(),
            9,
            mtime=0,
        )
        print(
            len(db["items"]),
            "items,",
            len(db["activities"]),
            "activities,",
            len(packed),
            "bytes",
        )
        staged = Path(tmp) / OUTPUT.name
        staged.write_bytes(packed)
        staged.replace(OUTPUT)


if __name__ == "__main__":
    main()
