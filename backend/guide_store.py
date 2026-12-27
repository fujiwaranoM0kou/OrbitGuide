"""Local review queue. One SQLite transaction for each work and its step associations."""

import json, sqlite3, time
from contextlib import closing, contextmanager
from pathlib import Path
from collections import defaultdict
from urllib.parse import urlsplit

if __package__:
    from . import guide_collect as c
    from .guide_topics import TASKS
else:
    import guide_collect as c
    from guide_topics import TASKS

ALL = dict(c.PAGES)
for t in TASKS:
    ALL["topic-" + t[0]] = dict(
        key="topic-" + t[0],
        name=t[1],
        category=t[4],
        english=t[3],
        general=t,
        refs=[],
        steps=[],
    )


def dumps(x):
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"))


class Library:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.path = self.root / "guide-library.sqlite3"
        with self.db() as db:
            db.executescript("""
   CREATE TABLE IF NOT EXISTS guides(route TEXT NOT NULL, work TEXT NOT NULL, state TEXT NOT NULL, item TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(route,work));
   CREATE TABLE IF NOT EXISTS prefs(k TEXT PRIMARY KEY,val TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS visits(route TEXT PRIMARY KEY,last INTEGER NOT NULL);
   """)

    @contextmanager
    def db(self):
        with closing(sqlite3.connect(self.path, timeout=15)) as db:
            with db:
                yield db

    def get(self, k, default=None):
        with self.db() as db:
            row = db.execute("SELECT val FROM prefs WHERE k=?", (k,)).fetchone()
            return json.loads(row[0]) if row else default

    def put(self, **values):
        with self.db() as db:
            db.executemany(
                "INSERT OR REPLACE INTO prefs VALUES(?,?)",
                [(k, dumps(v)) for k, v in values.items()],
            )

    def insert(self, key, row):
        if (
            key not in ALL
            or not c.canonical(row["url"])
            or c.canonical(row["url"])["id"] != row["id"]
        ):
            raise ValueError("Invalid guide")
        state = "review" if row["issues"] else "auto"
        with self.db() as db:
            ok = db.execute(
                "INSERT OR IGNORE INTO guides VALUES(?,?,?,?,?)",
                (key, row["id"], state, dumps(row), int(time.time())),
            ).rowcount
        return state if ok else None

    def extend(self, key, work, goals, fixed, possible):
        """Attach newly searchable chapters without overwriting a concurrent manual decision."""
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            saved = db.execute(
                "SELECT item,state FROM guides WHERE route=? AND work=?", (key, work)
            ).fetchone()
            if not saved or saved[1] not in ("auto", "manual"):
                return 0
            row = json.loads(saved[0])
            omitted = set(row.get("dismissed", []))
            allowed = {s["id"] for s in ALL[key]["steps"]} & set(goals)
            count = 0
            for sid in allowed:
                if sid in omitted or sid in row["steps"] or sid in row["possible"]:
                    continue
                if sid in fixed:
                    row["steps"][sid] = fixed[sid]
                    count += 1
                elif sid in possible:
                    row["possible"][sid] = possible[sid]
            row["examined"] = sorted(set(row.get("examined", [])) | allowed)
            db.execute(
                "UPDATE guides SET item=? WHERE route=? AND work=?",
                (dumps(row), key, work),
            )
            return count

    def decide(self, key, work, decision, step=None):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            rec = db.execute(
                "SELECT item,state FROM guides WHERE route=? AND work=?", (key, work)
            ).fetchone()
            if not rec:
                raise c.src.Problem("未找到该作品")
            r, state = json.loads(rec[0]), rec[1]
            if step:
                if decision not in ("approve", "dismiss", "unpin") or step not in {
                    s["id"] for s in ALL[key]["steps"]
                }:
                    raise c.src.Problem("无效步骤")
                if decision == "unpin":
                    if step in r["steps"]:
                        r["possible"][step] = r["steps"].pop(step)
                elif step in r["possible"]:
                    point = r["possible"].pop(step)
                    if decision == "approve":
                        r["steps"][step] = point
                    else:
                        r.setdefault("dismissed", []).append(step)
            else:
                if decision not in ("approve", "reject", "restore"):
                    raise c.src.Problem("无效审核操作")
                state = {
                    "approve": "manual",
                    "reject": "rejected",
                    "restore": "review",
                }[decision]
            db.execute(
                "UPDATE guides SET state=?,item=? WHERE route=? AND work=?",
                (state, dumps(r), key, work),
            )

    def rows(self):
        with self.db() as db:
            return [
                dict(json.loads(s), route=k, state=status, created=created)
                for k, status, s, created in db.execute(
                    "SELECT route,state,item,created FROM guides ORDER BY created DESC"
                )
                if k in ALL
            ]

    def visits(self):
        with self.db() as db:
            return dict(db.execute("SELECT route,last FROM visits"))

    def visit(self, k):
        with self.db() as db:
            db.execute("INSERT OR REPLACE INTO visits VALUES(?,?)", (k, time.time()))

    def custom(self):
        try:
            if (self.root / "orbit.sqlite3").is_file():
                with closing(
                    sqlite3.connect(
                        (self.root / "orbit.sqlite3").as_uri() + "?mode=ro", uri=True
                    )
                ) as active:
                    rec = active.execute(
                        "SELECT value FROM prefs WHERE k='custom' AND owner=COALESCE((SELECT value FROM meta WHERE k='active'),'local')"
                    ).fetchone()
                    custom = json.loads(rec[0]) if rec else []
            else:
                custom = json.loads((self.root / "user.json").read_bytes()).get(
                    "custom", []
                )
            if isinstance(custom, list):
                return [r for r in custom if isinstance(r, dict)]
        except (OSError, ValueError, TypeError, sqlite3.Error, AttributeError):
            pass
        return []

    def gaps(self, chinese=False):
        """Uncovered objectives. A generic route guide cannot satisfy an objective."""
        present = set()
        covered = set()
        for r in self.rows():
            if r["state"] in ("auto", "manual") and (
                not chinese or r["lang"] == "中文"
            ):
                present.add(r["route"])
                covered.update((r["route"], s) for s in r["steps"])
        for r in self.custom():
            if not chinese or r.get("language") == "中文":
                present.update(
                    k for k in (r.get("assignments") or []) if isinstance(k, str)
                )
        missing = {}
        for k, p in c.PAGES.items():
            steps = [
                s["id"]
                for s in p["steps"]
                if not (
                    s.get("clip") and (not chinese or s["clip"][0].startswith("bv-"))
                )
                and not any(
                    ref and (not chinese or ref.get("language") == "中文")
                    for ref in [s.get("section"), s.get("section", {}).get("other")]
                )
                and (k, s["id"]) not in covered
            ]
            no_page = not (
                p["refs"] or k in present or any(s.get("section") for s in p["steps"])
            )
            if chinese and not steps:
                continue
            if steps or no_page or not p["steps"]:
                missing[k] = dict(page=no_page, steps=steps, unsplit=not p["steps"])
        return missing

    def review_rows(self):
        """Evidence grade and age are computed at display time, never persisted as a player's Tier."""
        if __package__:
            from .guide_health import _version_check
        else:
            from guide_health import _version_check
        rows = self.rows()
        health = self.get("healthResults", {})
        # Domain diversity is one review signal. It does not imply agreement.
        hosts = defaultdict(set)
        for key, page in c.PAGES.items():
            for step in page["steps"]:
                sources = hosts[key, step["id"]]
                if step.get("clip"):
                    sources.add("bilibili.com")
                for entry in (
                    step.get("section"),
                    step.get("section", {}).get("other"),
                ):
                    if entry:
                        sources.add(
                            urlsplit(entry["url"]).netloc.lower().removeprefix("www.")
                        )
        for row in rows:
            if row["state"] not in ("auto", "manual"):
                continue
            host = urlsplit(row["url"]).netloc.lower().removeprefix("www.")
            for sid in row["steps"]:
                hosts[row["route"], sid].add(host)
        for row in rows:
            row["cross"] = [
                sid for sid in row["steps"] if len(hosts[row["route"], sid]) > 1
            ]
        for r in rows:
            version = _version_check(r.get("title", ""), r.get("published"))
            result = health.get(r["id"], {})
            if result.get("kind") in (
                "renamed",
                "missing",
                "version",
                "redirect",
                "fragment",
            ):
                version = " ".join(
                    dict.fromkeys(s for s in (version, result.get("reason")) if s)
                )
            if version:
                r["version"] = version
            if r["state"] in ("auto", "manual"):
                complete = all(r.get(k) for k in ("author", "published", "quote"))
                r["grade"] = (
                    ("A" if r.get("steps") else "B")
                    if complete and not version
                    else "C"
                )
        return rows

    def public(self):
        items = {}
        for r in self.rows():
            if r["state"] not in ("auto", "manual"):
                continue
            p = ALL[r["route"]]
            kind = (
                "build"
                if p["category"] in ("猎人", "术士", "泰坦", "配装")
                else "guide"
            )
            label = "剧情" if p["category"] == "主线" else p["category"]
            v = items.setdefault(
                r["id"],
                dict(
                    id=r["id"],
                    kind=kind,
                    title=r["title"],
                    sourceName=r["site"],
                    author=r["author"],
                    published=r["published"],
                    url=r["url"],
                    language=r["lang"],
                    category=label,
                    summary=" · ".join(
                        filter(
                            None,
                            [
                                r["author"],
                                r["site"],
                                r.get("dateType", "发布") + " " + r["published"],
                            ],
                        )
                    ),
                    tags=[],
                    assignments=[],
                    pointers={},
                    managed=True,
                ),
            )
            if r["medium"] == "视频":
                v.update(video=r["url"], videos=[dict(title=r["title"], url=r["url"])])
            v["tags"] = list(dict.fromkeys([*v["tags"], *r["tags"]]))
            if not p.get("general"):
                v["assignments"].append(r["route"])
            v["pointers"].update(
                {r["route"] + "/" + k: point for k, point in r["steps"].items()}
            )
        return list(items.values())
