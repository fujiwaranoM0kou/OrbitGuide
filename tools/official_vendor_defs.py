"""Update the small subset of public vendor display metadata needed by OrbitGuide.

Only downloads the public Chinese manifest. No credentials or live sales are involved.
"""

from pathlib import Path
import gzip
import json

import requests

VENDORS = (3361454721, 2190858386, 3751514131, 537912098, 153857624, 350061650)
DAILY_CATEGORY = 3124067419


def build():
    root = "https://www.bungie.net"
    response = requests.get(root + "/Platform/Destiny2/Manifest/", timeout=15)
    response.raise_for_status()
    manifest = response.json()["Response"]
    path = manifest["jsonWorldComponentContentPaths"]["zh-chs"][
        "DestinyVendorDefinition"
    ]
    response = requests.get(root + path, timeout=60)
    response.raise_for_status()
    definitions = response.json()
    out = {"version": manifest["version"], "source": root + path, "vendors": {}}
    daily = [
        int(k)
        for k, v in definitions.items()
        if v.get("returnWithVendorRequest")
        and [c["identifier"] for c in v["displayCategories"]] == [""]
        and any(c["categoryHash"] == DAILY_CATEGORY for c in v["categories"])
    ]
    if len(daily) != 16:
        raise ValueError("Review the Eververse daily category layout before updating.")
    out["daily"] = daily
    for key in (*VENDORS, *daily):
        data = definitions[str(key)]
        out["vendors"][str(key)] = {
            "bulk": data.get("returnWithVendorRequest", False),
            "failures": data["failureStrings"],
            "categories": [c["identifier"] for c in data["displayCategories"]],
            "items": {
                str(i["vendorItemIndex"]): [i["itemHash"], i["displayCategoryIndex"]]
                for i in data["itemList"]
            },
        }
    dest = Path(__file__).resolve().parents[1] / "public/official-vendor-defs.json.gz"
    dest.write_bytes(
        gzip.compress(
            json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0
        )
    )
    print(out["source"], dest.stat().st_size)


if __name__ == "__main__":
    build()
