"""Cache Bungie's unmodified activity artwork for the offline directory."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import re
import requests

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/activities"


def download(path):
    assert re.fullmatch(r"/img/destiny_content/pgcr/[\w.-]+\.jpg", path, re.I), path
    url = "https://www.bungie.net" + path
    f = OUTPUT / Path(path).name
    if not f.exists():
        with requests.Session() as conn:
            conn.mount("https://", requests.adapters.HTTPAdapter(max_retries=3))
            r = conn.get(url, timeout=16)
            r.raise_for_status()
        if not r.content.startswith(b"\xff\xd8") or not r.content.endswith(b"\xff\xd9"):
            raise ValueError(url)
        f.write_bytes(r.content)
    return url


if __name__ == "__main__":
    OUTPUT.mkdir(exist_ok=True)
    items = json.loads((ROOT / "src/data/routes.json").read_bytes())["paths"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        urls = list(
            pool.map(download, sorted({p["art"] for p in items if p.get("art")}))
        )
    (OUTPUT / "sources.txt").write_text(
        "Destiny 2 · © Bungie, Inc.\n" + "\n".join(urls) + "\n", "utf-8"
    )
    print(len(urls), "files")
