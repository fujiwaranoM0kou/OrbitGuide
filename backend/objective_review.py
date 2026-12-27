"""Read-only comparison of public objective terms and accepted guide pointers."""

import gzip
import hashlib
import json
import re
import time
from collections import defaultdict
from urllib.parse import urldefrag

if __package__:
    from .guide_store import c
    from .manifest_update import UUID, _open_installed
else:
    from guide_store import c
    from manifest_update import UUID, _open_installed


def _cached_objectives(root, snapshot):
    """Only use a complete, checksummed Chinese component for this installation."""
    cache = root / "components"
    name = "zh-chs_Objective.json"
    info = cache / (name + ".meta")
    archive = cache / (name + ".gz")
    try:
        if info.stat().st_size > 4096 or archive.stat().st_size > 64 << 20:
            return
        meta = json.loads(info.read_bytes())
        expected = f"/common/destiny2_content/json/zh-chs/DestinyObjectiveDefinition-{snapshot}.json"
        if meta["path"] != expected:
            return
        with archive.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != meta["sha256"]:
                return
            stream.seek(0)
            with gzip.GzipFile(fileobj=stream) as data:
                raw = data.read((64 << 20) + 1)
        if len(raw) <= 64 << 20:
            table = json.loads(raw)
            if isinstance(table, dict) and table:
                return table
    except (OSError, EOFError, KeyError, TypeError, ValueError):
        pass


def _references(step, accepted):
    if step.get("clip"):
        work, part = step["clip"]
        yield work, "中文", f"{work} · P{part}"
    section = step.get("section", {})
    for source in (section, section.get("other")):
        if source:
            url = source["url"]
            base = urldefrag(url).url
            video = c.canonical(url)
            work = (
                video["id"]
                if video and video["id"].startswith(("bv-", "yt-"))
                else "section-" + hashlib.sha256(base.encode()).hexdigest()[:24]
            )
            yield work, source["language"], source["title"] + " · " + url
    yield from accepted


def _compare_cache(row, table):
    if table is None:
        return []
    warnings = []
    for number in row["objectiveHashes"]:
        entry = table.get(str(number))
        if not isinstance(entry, dict) or not isinstance(
            entry.get("progressDescription"), str
        ):
            warnings.append(f"中文缓存缺少目标定义 {number}")
            continue
        current = re.sub(
            r"[\ue000-\uf8ff]|\[[^]]+\]", "", entry["progressDescription"]
        ).strip()
        for alias in row["aliases"]:
            if (
                alias["lang"] == "zh-chs"
                and alias["location"] in ("progress", "record")
                and alias["source"].endswith(f"#/{number}/progressDescription")
                and current != alias["text"]
            ):
                warnings.append(
                    f"目标 {number} · 随包「{alias['text']}」 → 中文缓存「{current[:180]}」"
                )
    return warnings


def _snapshot(lib):
    raw = (c.DATA / "objective-aliases.json").read_bytes()
    data = json.loads(raw)
    snapshot = data["snapshot"]
    if (
        type(data["version"]) is not int
        or data["version"] != 1
        or not re.fullmatch(UUID, snapshot)
    ):
        raise ValueError("Invalid index")
    steps = {
        (p["key"], s["id"]): s
        for p in c.PAGES.values()
        if not p.get("old") and p["category"] in ("主线", "突袭", "地牢")
        for s in p["steps"]
    }
    rows = data["steps"]
    if (
        not isinstance(rows, list)
        or not rows
        or len(rows) != len(steps)
        or {(r["path"], r["step"]) for r in rows} != steps.keys()
        or not isinstance(data.get("pending", []), list)
    ):
        raise ValueError("Invalid objective coverage")
    root = lib.root / "manifest"
    installed = _open_installed(root)
    local = installed["snapshot"] if installed else None
    table = _cached_objectives(root, local) if local else None
    health = lib.get("healthResults", {})
    accepted = defaultdict(list)
    for work in lib.rows():
        if work["state"] in ("auto", "manual"):
            for sid, point in work["steps"].items():
                accepted[work["route"], sid].append(
                    (work["id"], work["lang"], work["id"] + " · " + point["url"])
                )
    details = {}
    warnings = {}
    chinese = linked = 0
    checked = set()
    sources = set()
    for row in rows:
        key = row["path"], row["step"]
        hashes = row["objectiveHashes"]
        if (
            not isinstance(hashes, list)
            or not hashes
            or any(type(h) is not int or not 0 <= h <= 0xFFFFFFFF for h in hashes)
            or not isinstance(row["aliases"], list)
            or not row["aliases"]
        ):
            raise ValueError("Invalid objective row")
        ident = "/".join(key)
        if ident in details:
            raise ValueError("Duplicate step")
        status = {"unique": "任务行无重复", "ambiguous": "需补证", "manual": "手选"}[
            row["status"]
        ]
        lines = [status, "目标编号 " + ", ".join(map(str, row["objectiveHashes"]))]
        if row.get("questHash"):
            lines.append(f"任务编号 {row['questHash']}")
        for alias in row["aliases"]:
            if not isinstance(alias["conflicts"], list) or any(
                not isinstance(alias[field], str) or not alias[field].strip()
                for field in ("lang", "location", "text", "source")
            ):
                raise ValueError("Invalid objective alias")
            conflict = (
                " · 重复 " + ", ".join(alias["conflicts"]) if alias["conflicts"] else ""
            )
            # A new Manifest UUID alone should not flag every step as edited.
            origin = alias["source"].replace(snapshot, "{snapshot}")
            lines.append(
                f"{alias['lang']} · {alias['location']} · {alias['text']}{conflict} · {origin}"
            )
        issues = _compare_cache(row, table)
        refs = list(_references(steps[key], accepted[key]))
        linked += bool(refs)
        chinese += any(lang == "中文" for _, lang, _ in refs)
        for work, lang, point in refs:
            sources.add(work)
            lines.append(f"{lang}定位 · {point}")
            result = health.get(work)
            if result:
                checked.add(work)
                if result["kind"] != "ok":
                    issues.append(work + " · " + result.get("reason", "原站待复核"))
        if issues:
            warnings[ident] = issues
        details[ident] = sorted(lines)
    return {
        "checkedAt": int(time.time()),
        "snapshot": snapshot,
        "installed": local,
        "digest": hashlib.sha256(raw).hexdigest(),
        "version": data["version"],
        "total": len(details),
        "chinese": chinese,
        "linked": linked,
        "checked": len(checked),
        "sources": len(sources),
        "cache": table is not None,
        "pending": len(data.get("pending", [])),
        "details": details,
        "warnings": warnings,
    }


def audit(lib):
    """Called under the weekly cycle lock. Commit a complete baseline and report together."""
    try:
        current = _snapshot(lib)
        previous = lib.get("objectiveBaseline")
        before = previous["details"] if previous else {}
        after = current["details"]
        changes = []
        if previous:
            for key in sorted(before.keys() | after.keys()):
                if before.get(key) == after.get(key):
                    continue
                old, new = set(before.get(key, [])), set(after.get(key, []))
                changes.append(
                    {
                        "id": key,
                        "removed": sorted(old - new),
                        "added": sorted(new - old),
                    }
                )
        report = {k: v for k, v in current.items() if k != "details"}
        report.update(
            changes=changes,
            previous=previous
            and {
                k: previous[k] for k in ("checkedAt", "snapshot", "installed", "digest")
            },
        )
        values = {"objectiveBaseline": current, "objectiveReport": report}
        if changes:
            values["objectiveLastChanges"] = report
        lib.put(**values)
        return report
    except (OSError, ValueError, TypeError, AttributeError, KeyError, IndexError):
        return {"error": "词条索引或本地资料无法核对，已保留上次结果。"}
