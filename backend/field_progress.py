"""Read-only progress projection and opt-in public deepsight.gg catalog updates."""

import gzip, json, os, threading, time
from collections import Counter
from pathlib import Path
import requests
from tools import field_data as fd


def relevant(index):
    return {
        str(item["record"])
        for name in ("patterns", "catalyst")
        for item in index[name].values()
        if item.get("record")
    }


def bundle():
    return json.loads((fd.SRC / "field.json").read_bytes())


_visible = None


def collect(response, character_id):
    global _visible
    if _visible is None:
        _visible = relevant(bundle())

    def nested(data, *keys):
        for k in keys:
            data = data.get(k) if isinstance(data, dict) else None
        return data if isinstance(data, dict) else {}

    result = {}
    for records in (
        nested(response, "profileRecords", "data", "records"),
        nested(response, "characterRecords", "data", str(character_id), "records"),
    ):
        for key in _visible.intersection(records):
            record = records[key]
            if not isinstance(record, dict):
                continue
            state = record.get("state")
            if type(state) is int and state & 16:
                continue
            visible = {}
            if type(state) is int and state >= 0:
                visible["complete"] = not bool(state & 4)
            goals = []
            for o in record.get("objectives") or []:
                if not isinstance(o, dict) or o.get("visible") is False:
                    continue
                h, v, n = (
                    o.get(s) for s in ("objectiveHash", "progress", "completionValue")
                )
                if (
                    all(type(x) is int for x in (h, v, n))
                    and h > 0
                    and v >= 0
                    and n > 0
                ):
                    goals.append(dict(hash=h, value=v, total=n))
            if visible or goals:
                result[key] = dict(**visible, goals=goals)
    return result


def download():
    out = []
    for kind in ("DropTable", "Catalyst"):
        url = "https://definition.deepsight.gg/Deepsight" + kind + "Definition.json"
        with requests.get(
            url, timeout=(5, 12), stream=True, allow_redirects=False
        ) as r:
            if r.status_code != 200:
                raise ValueError
            buf = bytearray()
            for data in r.iter_content(65536):
                buf.extend(data)
                if len(buf) > 3 * 1024 * 1024:
                    raise ValueError
        raw = json.loads(buf)
        if (
            not isinstance(raw, dict)
            or not 15 <= len(raw) <= 10000
            or any(
                not k.isdecimal()
                or not isinstance(row, dict)
                or row.get("hash") != int(k)
                for k, row in raw.items()
            )
        ):
            raise ValueError
        out.append(raw)
    return out


def _coverage(index):
    # Count a repeated drop once per encounter, keeping its activity association.
    drops = index["drops"]
    catalysts = index["catalyst"]
    return (
        Counter(drops.keys()),
        Counter({key: len(groups) for key, groups in drops.items()}),
        Counter(
            (key, item["hash"])
            for key, groups in drops.items()
            for group in groups
            for item in group["items"]
        ),
        Counter((key, row["record"]) for key, row in catalysts.items()),
        Counter(
            (key, goal) for key, row in catalysts.items() for goal in row["objectives"]
        ),
        # Some valid objectives have no localized display text.
        Counter(key for key, row in catalysts.items() if row["goals"]),
    )


class FieldIndex:
    def __init__(self, root, manifest):
        global _visible
        self.lock = threading.Lock()
        self.path = Path(root) / "field-community.json"
        self.facts = manifest.path("field-facts.json.gz") or (
            fd.BASE / "tools/field-facts.json.gz"
        )
        self.active = None
        self.invalid = False
        try:
            if self.path.is_file() and self.path.stat().st_size < 6 * 1024 * 1024:
                saved = json.loads(self.path.read_bytes())
                self.active = self.build(saved["data"], saved["checked"])
        except Exception:
            self.invalid = True
        if self.active is None and manifest.path("field-facts.json.gz"):
            try:
                self.active = self.build(
                    json.loads(
                        gzip.decompress(
                            (fd.BASE / "tools/field-sources.json.gz").read_bytes()
                        )
                    ),
                    None,
                )
            except Exception:
                self.invalid = True
        _visible = relevant(self.active or bundle())

    def build(self, source, checked):
        facts = json.loads(gzip.decompress(self.facts.read_bytes()))
        data = fd.produce(facts, *source)
        if checked:
            data["checked"] = checked
        for row in data["catalyst"].values():
            goals = row["objectives"]
            allowed = facts["records"][str(row["record"])]["objectiveHashes"]
            if (
                not isinstance(goals, list)
                or not goals
                or any(type(h) is not int or h <= 0 or h not in allowed for h in goals)
                or len(set(goals)) != len(goals)
            ):
                raise ValueError("Invalid catalyst objectives")
        for k, v in data["drops"].items():
            if not isinstance(v, list) or not v:
                raise ValueError
            for g in v:
                if not isinstance(g["title"], str) or not g["items"]:
                    raise ValueError
        # Validate saved updates on startup too. New rows cannot mask lost ones.
        current = _coverage(data)
        for baseline in (bundle(), self.active):
            if baseline is not None and any(
                (new & old).total() < old.total() * 0.9
                for new, old in zip(current, _coverage(baseline), strict=True)
            ):
                raise ValueError("Incomplete encounter or catalyst coverage")
        return data

    def read(self):
        if self.invalid and not self.active:
            return json.dumps(dict(bundle(), warning=True), ensure_ascii=False)
        return json.dumps(self.active, ensure_ascii=False) if self.active else ""

    def refresh(self):
        if not self.lock.acquire(False):
            return {"error": "正在更新中"}
        try:
            data = download()
            checked = int(time.time())
            latest = self.build(data, checked)
            previous = self.active or bundle()
            changed = any(previous[k] != latest[k] for k in ("drops", "catalyst"))
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(
                json.dumps(dict(data=data, checked=checked), ensure_ascii=False),
                encoding="utf8",
            )
            os.replace(tmp, self.path)
            return dict(changed=changed, checked=checked)
        except Exception:
            return {"error": "未能获取或核验 deepsight.gg 数据，已保留原资料。"}
        finally:
            self.lock.release()
