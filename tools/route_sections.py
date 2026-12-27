"""Attach reviewed chapter links to stable objective ids. No user data or model calls."""

from pathlib import Path
import json
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
FILE = ROOT / "src/data/routes.json"


def enrich(data):
    extra = json.loads((ROOT / "tools/route_sections.json").read_bytes())
    for file in (
        "routes_exotic.json",
        "routes_puzzles.json",
        "routes_legacy.json",
        "routes_strikes.json",
        "routes_battles.json",
        "routes_campaign.json",
        "routes_zh.json",
    ):
        addition = json.loads((ROOT / "tools" / file).read_bytes())
        extra["extra"].extend(addition["extra"])
        for field in ("sections", "chapters", "add", "refs"):
            for key, value in addition[field].items():
                bucket = extra[field]
                if key not in bucket:
                    bucket[key] = value
                elif field == "refs":
                    bucket[key] = list(dict.fromkeys(bucket[key] + value))
                elif field == "sections":
                    for sid, row in value.items():
                        previous = bucket[key].get(sid, {}).get("section")
                        if (
                            previous
                            and row.get("section")
                            and previous["url"] != row["section"]["url"]
                        ):
                            row["section"].setdefault("other", previous)
                        bucket[key][sid] = {**bucket[key].get(sid, {}), **row}
                else:
                    raise ValueError(f"duplicate route source {file} {field} {key}")
    paths = {p["key"]: p for p in data["paths"]}
    data["chapters"].update(extra["chapters"])
    for work in extra["extra"]:
        if not any(x["id"] == work["id"] for x in data["extra"]):
            data["extra"].append(work)
    for key, refs in extra["refs"].items():
        prior = paths[key]["refs"]
        paths[key]["refs"] = list(dict.fromkeys([*refs, *prior]))
    for key, rows in extra["add"].items():
        old = paths[key]["steps"]
        if old and not set(s["id"] for s in old).issubset(s["id"] for s in rows):
            raise ValueError("Refusing to replace unrelated objectives: " + key)
        paths[key]["steps"] = rows
    for key, entries in extra["sections"].items():
        current = {s["id"]: s for s in paths[key]["steps"]}
        for sid, fields in entries.items():
            current[sid].update(fields)

    # Triumph tracking lists Vorgeth first. Gameplay starts with the labyrinth.
    throne = paths["shattered-throne"]["steps"]
    if "迷宫" in throne[1]["text"]:
        throne[0], throne[1] = throne[1], throne[0]
        for n, s in enumerate(throne, 1):
            s["num"] = n
    for p in paths.values():
        for s in p["steps"]:
            if "clip" in s:
                w, part = s["clip"]
                assert w in p["refs"] and 0 < part <= len(data["chapters"][w]), s
            primary = s.get("section", {})
            for pointer in (s.get("origin"), primary, primary.get("other")):
                if not pointer:
                    continue
                link = urlsplit(pointer["url"])
                assert link.scheme == "https" and pointer["title"], pointer
                if link.netloc == "www.youtube.com":
                    assert link.path == "/watch" and re.fullmatch(
                        r"v=[A-Za-z0-9_-]{11}&t=\d{1,6}s", link.query
                    ), pointer
                    continue
                if link.netloc == "www.bilibili.com":
                    assert re.fullmatch(
                        r"/video/BV[A-Za-z0-9]{10}/?", link.path
                    ) and re.fullmatch(r"t=\d{1,6}", link.query), pointer
                    continue
                assert (
                    link.netloc
                    in {
                        "www.destinypedia.com",
                        "www.shacknews.com",
                        "safemoond2.com",
                        "thepsychdr.com",
                        "www.gameskinny.com",
                        "progametalk.com",
                        "www.destructoid.com",
                        "dotesports.com",
                        "d2.destinygamewiki.com",
                        "www.gfinityesports.com",
                        "www.vgover.com",
                        "destiny.wiki",
                        "thegamepost.com",
                        "www.highgroundgaming.com",
                        "primagames.com",
                        "www.endgamexpress.com",
                        "www.111cn.net",
                        "www.polygon.com",
                        "www.keengamer.com",
                        "www.9game.cn",
                        "www.gamersky.com",
                        "www.gamepur.com",
                        "gamerjournalist.com",
                        "culturedvultures.com",
                    }
                    and link.fragment
                    and pointer["title"]
                ), pointer
    return data


def write(data):
    FILE.write_text(
        json.dumps(enrich(data), ensure_ascii=False, separators=(",", ":")) + "\n",
        "utf8",
    )


if __name__ == "__main__":
    write(json.loads(FILE.read_bytes()))
