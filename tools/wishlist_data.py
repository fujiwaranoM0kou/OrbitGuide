"""Compile the pinned, MIT-licensed DIM wishlist verbatim by item ID, never combine rows.

Use --cache build to reuse already verified pinned-choosy_voltron.txt and pinned-LICENSE.
"""

from __future__ import annotations

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

import requests

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "public/dim-rolls.zip"
REPO = "48klocs/dim-wish-list-sources"
REV = "517a2050d7c385ad41e99bcd285ea09059bbba13"
FILE = "choosy_voltron.txt"
DIGEST = {
    FILE: "6c3cfcc94b2056bf6c865675a359819dac8a3e40476c49798fd0f612212ed890",
    "LICENSE": "ee81feeba0f4d199a7809363c22f658b73b9d77e70e727482416b52d30023196",
}
LINE = re.compile(
    r"dimwishlist:item=(-?\d+)(?:&perks=(\d+(?:,\d+)*))?(?:#notes(?::(.*))?)?"
)
SOURCE = re.compile(r"//\s*taken from (https://github\.com/[^ \t]+)", re.I)
GOD = re.compile(r"(?<![\w-])(?:god-(pve|pvp)|(pve|pvp)-god(?:roll)?)(?![\w-])", re.I)


AEGIS_REV = "5757982fdb26ce05938ce510f32591464faeefc3"
AEGIS_FILE = "dim_wishlists/aegis_endgame_spreadsheet_dim_wishlist.txt"
AEGIS_DIGEST = {
    AEGIS_FILE: "c23b976b324ee61832b3ebfbdc7e26c4ffe446df3f5f5d20a62054a554d4613f",
    "LICENSE": "3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986",
}


def read_file(cache, name, aegis=False):
    repo, rev, digest, prefix = (
        ("JxPv2/D2-Stuff", AEGIS_REV, AEGIS_DIGEST, "aegis-")
        if aegis
        else (REPO, REV, DIGEST, "pinned-")
    )
    path = cache / (prefix + Path(name).name) if cache else None
    if path and path.exists():
        data = path.read_bytes()
    else:
        response = requests.get(
            f"https://raw.githubusercontent.com/{repo}/{rev}/{name}", timeout=90
        )
        response.raise_for_status()
        data = response.content
    if hashlib.sha256(data).hexdigest() != digest[name]:
        raise ValueError("Unexpected bytes: " + name)
    if path and not path.exists():
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)
    return data


def labels(note):
    """Keep the curator's mode and explicit God flags, not free-form mentions of 'god'."""
    words, _, tags = note.lower().partition("|tags:")
    flags = tags or " ".join(re.findall(r"\(([^()]*(?:pve|pvp)[^()]*)\)", words[:240]))
    modes = [mode for mode in ("pve", "pvp") if re.search(r"\b" + mode + r"\b", flags)]
    god_modes = list(dict.fromkeys(a or b for a, b in GOD.findall(flags)))
    return modes, god_modes


def parse(text):
    by_weapon = defaultdict(list)
    sources = []
    source_map = {}
    title = note = url = pending_url = ""
    for line_no, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        origin = SOURCE.fullmatch(line)
        if origin:
            pending_url = origin[1]
        elif line.startswith("title:"):
            title = line[6:].strip()
            url, pending_url, note = pending_url, "", ""
        elif not line:
            note = ""
        elif line.lower().startswith("//notes:"):
            note = line[8:].strip()
        elif line.startswith("dimwishlist:"):
            hit = LINE.fullmatch(line)
            if not hit:
                raise ValueError(f"Unrecognized DIM entry at line {line_no}")
            h = int(hit[1])
            perks = list(map(int, hit[2].split(","))) if hit[2] else []
            if h == 0 or h == -69420 or (h > 0 and not perks) or (h < 0 and perks):
                raise ValueError(f"Review changed wishlist semantics at line {line_no}")
            modes, god = labels(hit[3] or note) if h > 0 else ([], [])
            key = title, url, tuple(modes), tuple(god)
            if key not in source_map:
                source_map[key] = len(sources)
                sources.append(dict(title=title, origin=url, modes=modes, god=god))
            by_weapon[abs(h)].append([source_map[key], line_no, *perks])
    return by_weapon, sources


def equivalents():
    """Only equate an enhanced plug with a same-name base in its own Manifest socket."""
    pools = json.loads((ROOT / "src/data/perk-pools.json").read_bytes())
    plugs = pools["plugs"]
    links = defaultdict(set)
    for g in pools["groups"]:
        if g["tab"] == "模组":
            continue
        for enhanced in g.get("enhanced", []):
            for h in g["base"]:
                if plugs[str(h)]["name"] == plugs[str(enhanced)]["name"]:
                    links[enhanced].add(h)
    return {h: next(iter(rows)) for h, rows in links.items() if len(rows) == 1}


def build(cache):
    aegis = read_file(cache, AEGIS_FILE, True)
    aegis_license = read_file(cache, "LICENSE", True)
    data = read_file(cache, FILE)
    license_text = read_file(cache, "LICENSE")
    weapons, sources = parse(data.decode("utf-8-sig"))
    total = sum(len(group) for group in weapons.values())
    negatives = sum(len(r) == 2 for group in weapons.values() for r in group)
    info = {
        "revision": REV,
        "aegis": f"https://github.com/JxPv2/D2-Stuff/blob/{AEGIS_REV}/{AEGIS_FILE}",
        "name": FILE,
        "repository": REPO,
        "positive": total - negatives,
        "negative": negatives,
        "source": f"https://github.com/{REPO}/blob/{REV}/{FILE}",
        "sha256": DIGEST[FILE],
    }
    assert info["positive"] == 294584 and negatives == 53
    work = TARGET.with_suffix(".tmp")
    with ZipFile(work, "w", compression=ZIP_DEFLATED) as z:

        def write(name, value):
            raw = (
                value
                if isinstance(value, bytes)
                else json.dumps(
                    value, separators=(",", ":"), ensure_ascii=False
                ).encode("utf8")
            )
            z.writestr(ZipInfo(name), raw, compress_type=ZIP_DEFLATED, compresslevel=9)

        write("LICENSE", license_text)
        write("index.json", dict(info=info, sources=sources, base=equivalents()))
        for weapon in sorted(weapons):
            write(str(weapon) + ".json", weapons[weapon])
    work.replace(TARGET)
    folder = ROOT / "public/aegis"
    folder.mkdir(exist_ok=True)
    (folder / "endgame.txt").write_bytes(aegis)
    (folder / "LICENSE.txt").write_bytes(aegis_license)
    (ROOT / "public/licenses/DIM-Wish-Lists.txt").write_bytes(license_text)
    print(
        total,
        "rows",
        len(weapons),
        "weapon ids",
        len(sources),
        "source/tag groups",
        TARGET.stat().st_size,
        "bytes",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path)
    build(parser.parse_args().cache)
