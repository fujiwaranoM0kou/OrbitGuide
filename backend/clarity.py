"""Fetch a fixed public catalog on explicit request. Never send item or account identifiers."""

import threading, time
import requests

URL = "https://data.d2clarity.com/reference/v2/lines/en.json"
_lock = threading.Lock()
_cache = None
_expire = 0


def lookup(data, key):
    if data.get("shape") != "lines" or data.get("format") != 2:
        raise ValueError
    perk = data["perks"].get(str(key))
    if not perk:
        return {"absent": True}
    index = perk.get("description")
    if type(index) != int or not 0 <= index < len(data["descriptions"]):
        return {"absent": True}
    lines = data["descriptions"][index].get("en", [])
    texts = []
    for line in lines:
        if not line.get("parts"):
            continue
        sentence = "".join(
            part.get("text")
            or ("[" + part["symbol"] + "] " if part.get("symbol") else "")
            for part in line["parts"]
        ).strip()
        if sentence:
            texts.append(sentence)
    if not texts:
        return {"absent": True}
    return {
        "lines": texts,
        "name": perk["name"],
        "edited": perk.get("edited", {}).get("en", {}).get("at", "")[:10],
    }


def read_perk(key):
    global _cache, _expire
    if type(key) != int or not 0 < key <= 4294967295:
        return {"absent": True}
    try:
        with _lock:
            if _cache is None or _expire < time.monotonic():
                with requests.get(
                    URL, timeout=(5, 12), allow_redirects=False, stream=True
                ) as r:
                    if r.status_code != 200:
                        raise ValueError
                    import json

                    buf = bytearray()
                    for part in r.iter_content(65536):
                        buf.extend(part)
                        if len(buf) > 10 * 1024 * 1024:
                            raise ValueError
                    catalog = json.loads(buf)
                    answer = lookup(catalog, key)
                    _cache = catalog
                    _expire = time.monotonic() + 12 * 3600
                    return answer
            return lookup(_cache, key)
    except (
        requests.RequestException,
        KeyError,
        TypeError,
        AttributeError,
        ValueError,
        IndexError,
    ):
        return {"error": "Clarity 数据暂时不可用，请稍后再试。"}
