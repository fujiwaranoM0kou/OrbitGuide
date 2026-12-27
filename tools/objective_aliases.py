"""Build and audit candidate search terms from the public, pinned route manifest."""

import argparse
import json
import re
import unicodedata
from collections import Counter, defaultdict
from copy import deepcopy
from pathlib import Path
from urllib.request import urlopen
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/data"
OUTPUT = DATA / "objective-aliases.json"
CACHE = ROOT / "tools/guardian-cache"
LANGS = ("zh-chs", "en")
CATEGORIES = {"主线", "突袭", "地牢"}
PILOTS = {"new-light", "witch-ritual", "vault-of-glass", "prophecy"}
GENERIC = {
    "已完成任务",
    "任务已完成",
    "任务完成",
    "已完成打击",
    "已解锁",
    "missioncompleted",
    "strikecompleted",
    "questcompleted",
    "unlocked",
}


def paths(routes):
    return [
        p for p in routes["paths"] if not p.get("old") and p["category"] in CATEGORIES
    ]


def normalize(text):
    return "".join(
        c for c in unicodedata.normalize("NFKC", text).lower() if c.isalnum()
    )


def source(snapshot, lang, table):
    version = UUID(snapshot)
    return f"https://www.bungie.net/common/destiny2_content/json/{lang}/Destiny{table}Definition-{version}.json"


def definitions(snapshot, lang, table):
    file = CACHE / f"{lang}_{table}.json"
    if file.is_file():
        return json.loads(file.read_bytes())
    # Never read credentials or the user's account. No write to shared caches.
    with urlopen(source(snapshot, lang, table), timeout=160) as response:
        return json.load(response)


def term(lang, text, kind, location, url):
    return {
        "lang": lang,
        "text": text,
        "kind": kind,
        "location": location,
        "source": url,
        "conflicts": [],
    }


def chapters(step):
    section = step["section"]
    for ref in (section, section.get("other")):
        if ref:
            title = ref["title"]
            lang = "zh-chs" if re.search(r"[\u3400-\u9fff]", title) else "en"
            yield term(lang, title, "record", "chapter", ref["url"])


def quest_text(text, lang):
    # Use one short, literal line. Longer lore paragraphs remain in routes.json.
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    limit = 64 if lang == "zh-chs" else 150
    for line in reversed(lines):
        if len(line) <= limit:
            return line
    return re.split(r"(?<=。)|(?<=\.)\s+", lines[0])[0][:limit].rstrip()


def signature(row, alias):
    return (
        row["path"],
        alias["lang"],
        alias["kind"] == "record",
        normalize(alias["text"]),
    )


def classify(rows):
    indexes = defaultdict(set)
    for row in rows:
        for alias in row["aliases"]:
            indexes[signature(row, alias)].add(row["step"])
    for row in rows:
        row["status"] = "manual"
        for alias in row["aliases"]:
            alias["conflicts"] = sorted(indexes[signature(row, alias)] - {row["step"]})
            if alias["kind"] == "quest":
                if alias["conflicts"]:
                    row["status"] = "ambiguous"
                elif row["status"] == "manual":
                    row["status"] = "unique"


def pending():
    # Published transcript only. No corroborating frame or verified current version.
    return [
        {
            "path": "prophecy",
            "step": step,
            "lang": "en",
            "text": text,
            "location": "transcript",
            "version": "Season of Arrivals",
            "source": "https://www.youtube.com/watch?v=UpQwjCH0HtI",
        }
        for step, text in (
            ("o1106016953", "Defeat the Phalanx Echo"),
            ("o1106016955", "Defeat the Kell Echo"),
        )
    ]


def build(routes, english):
    snapshot = routes["snapshot"]
    rows = []
    for path in paths(routes):
        for step in path["steps"]:
            sid = step["id"]
            number = int(sid[1:])
            row = {"path": path["key"], "step": sid, "aliases": []}
            if path["category"] == "主线":
                row["questHash"] = number
                for lang, text in zip(LANGS, (step["text"], english[sid])):
                    url = (
                        source(snapshot, lang, "InventoryItem")
                        + f"#/{number}/displayProperties/description"
                    )
                    row["aliases"].append(
                        term(lang, quest_text(text, lang), "quest", "description", url)
                    )
            else:
                row["objectiveHashes"] = [number]
                row["aliases"].extend(chapters(step))
            rows.append(row)
    for lang in LANGS:
        items = definitions(snapshot, lang, "InventoryItem")
        for row in rows:
            if "questHash" not in row:
                continue
            item = items[str(row["questHash"])]
            hashes = item["objectives"]["objectiveHashes"]
            raw = re.sub(
                r"[\ue000-\uf8ff]", "", item["displayProperties"]["description"]
            )
            if row.setdefault("objectiveHashes", hashes) != hashes or not any(
                a["lang"] == lang and a["kind"] == "quest" and a["text"] in raw
                for a in row["aliases"]
            ):
                raise ValueError(f"Manifest mismatch {row['step']} {lang}")
        del items
        objectives = definitions(snapshot, lang, "Objective")
        for row in rows:
            kind = "objective" if "questHash" in row else "record"
            location = "progress" if kind == "objective" else "record"
            for number in row["objectiveHashes"]:
                raw = objectives[str(number)]["progressDescription"]
                text = re.sub(r"[\ue000-\uf8ff]|\[[^]]+\]", "", raw).strip()
                key = normalize(text)
                if not key or (
                    kind == "objective" and (key in GENERIC or len(key) < 4)
                ):
                    continue
                url = (
                    source(snapshot, lang, "Objective")
                    + f"#/{number}/progressDescription"
                )
                row["aliases"].append(term(lang, text, kind, location, url))
    classify(rows)
    return {"version": 1, "snapshot": snapshot, "steps": rows, "pending": pending()}


def check(data, routes, english):
    if data["version"] != 1 or data["snapshot"] != routes["snapshot"]:
        raise ValueError("Version mismatch")
    rows = data["steps"]
    expected = [(p["key"], s) for p in paths(routes) for s in p["steps"]]
    if [(r["path"], r["step"]) for r in rows] != [(p, s["id"]) for p, s in expected]:
        raise ValueError("Route coverage mismatch")
    for row, (_, step) in zip(rows, expected):
        sid = step["id"]
        number = int(sid[1:])
        quest = sid.startswith("q")
        hashes = row["objectiveHashes"]
        if not hashes or not all(type(h) is int and 0 < h < 2**32 for h in hashes):
            raise ValueError(f"Invalid objective hash {sid}")
        if quest and row.get("questHash") != number:
            raise ValueError(f"Invalid quest {sid}")
        if not quest and ("questHash" in row or hashes != [number]):
            raise ValueError(f"Invalid record {sid}")
        references = [] if quest else list(chapters(step))
        for alias in row["aliases"]:
            lang, kind, text = alias["lang"], alias["kind"], alias["text"]
            if lang not in LANGS or not normalize(text):
                raise ValueError(f"Invalid term {sid}")
            if alias["location"] == "chapter":
                references.remove(dict(alias, conflicts=[]))
                continue
            if kind == "quest" and quest:
                raw = step["text"] if lang == "zh-chs" else english[sid]
                if text != quest_text(raw, lang) or alias["location"] != "description":
                    raise ValueError(f"Invalid description {sid}")
                urls = [
                    source(data["snapshot"], lang, "InventoryItem")
                    + f"#/{number}/displayProperties/description"
                ]
            elif (kind, alias["location"]) == (
                ("objective", "progress") if quest else ("record", "record")
            ):
                urls = [
                    source(data["snapshot"], lang, "Objective")
                    + f"#/{h}/progressDescription"
                    for h in hashes
                ]
            else:
                raise ValueError(f"Unverified evidence {sid}")
            if alias["source"] not in urls:
                raise ValueError(f"Unknown source {sid}")
        location = "description" if quest else "record"
        if references or {
            a["lang"] for a in row["aliases"] if a["location"] == location
        } != set(LANGS):
            raise ValueError(f"Missing reference {sid}")
    reviewed = deepcopy(rows)
    classify(reviewed)
    if reviewed != rows or data["pending"] != pending():
        raise ValueError("Review conflict, status or transcript changed")


def report(data, routes, review):
    print("| 路线 | 步骤 | 任务编号 | 任务行无重复 | 需补证 | 手选 | 已核屏幕 |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for path in paths(routes):
        if (
            review
            and review != path["key"]
            and not (review == "pilots" and path["key"] in PILOTS)
        ):
            continue
        rows = [r for r in data["steps"] if r["path"] == path["key"]]
        counts = Counter(r["status"] for r in rows)
        print(
            f"| {path['name']} | {len(rows)} | {sum('questHash' in r for r in rows)} | "
            f"{counts['unique']} | {counts['ambiguous']} | {counts['manual']} | 0 |"
        )
        if review:
            for row in rows:
                print(row["step"], row["status"], *row["objectiveHashes"])
                for alias in row["aliases"]:
                    print(
                        " ",
                        alias["location"],
                        alias["lang"],
                        alias["text"],
                        *alias["conflicts"],
                        alias["source"],
                    )
            for item in data["pending"]:
                if item["path"] == path["key"]:
                    print("待核帧", item)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--build", action="store_true", help="Rebuild from public definitions"
    )
    mode.add_argument(
        "--verify", action="store_true", help="Compare with a fresh build"
    )
    mode.add_argument("--check", action="store_true", help="Offline audit (default)")
    parser.add_argument("--review", help="Route key or pilots")
    args = parser.parse_args()
    routes = json.loads((DATA / "routes.json").read_bytes())
    english = json.loads((DATA / "story-en.json").read_bytes())
    if args.review and args.review not in {
        "pilots",
        *(p["key"] for p in paths(routes)),
    }:
        parser.error("Unknown route key")
    data = build(routes, english) if args.build else json.loads(OUTPUT.read_bytes())
    check(data, routes, english)
    if args.verify and data != build(routes, english):
        raise ValueError("Bundle differs from public definitions")
    if args.build:
        OUTPUT.write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf8",
        )
    report(data, routes, args.review)


if __name__ == "__main__":
    main()
