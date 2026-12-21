"""Build the Chinese labels for personal item objectives and clan weekly rewards."""

from __future__ import annotations
import gzip
import json
from pathlib import Path
import re
import requests

ROOT = Path(__file__).resolve().parents[1]
REV = "e677f6ea-2a1e-48d4-a8c8-700a39a62585"
BASE = "https://www.bungie.net/common/destiny2_content/json/zh-chs/"


def read(table):
    resp = requests.get(f"{BASE}Destiny{table}Definition-{REV}.json", timeout=45)
    resp.raise_for_status()
    return resp.json()


def text(val):
    phrase = re.sub(r"[\ue000-\uf8ff]", "", val or "").strip()
    return "" if "{" in phrase or "%" in phrase else phrase


def build():
    objectives = {}
    for uid, row in read("Objective").items():
        if row.get("redacted"):
            continue
        label = text(row.get("progressDescription")) or text(
            row.get("displayProperties", {}).get("name")
        )
        if label:
            objectives[uid] = label
    weekly = {}
    for row in read("Milestone").values():
        if row.get("friendlyName") != "ClanObjectives":
            continue
        for cat, group in row["rewards"].items():
            weekly[cat] = {
                "period": group["displayProperties"]["name"],
                "entries": {
                    h: v["displayProperties"]["name"] for h, v in group["rewardEntries"].items()
                },
            }
    if not weekly or not objectives:
        raise RuntimeError("Missing localized definitions")
    snapshot = {"weekly": weekly, "objectives": objectives}
    target = ROOT / "public/career-defs.json.gz"
    target.write_bytes(
        gzip.compress(
            json.dumps(snapshot, separators=(",", ":"), ensure_ascii=False).encode(), 9, mtime=0
        )
    )
    print(
        f"{len(objectives)} objectives | {len(weekly)} clan reward groups | {target.stat().st_size} bytes"
    )


if __name__ == "__main__":
    build()
