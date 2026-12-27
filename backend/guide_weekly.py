"""Weekly, bounded discovery. One worker per Windows profile including scheduled runs."""

import re, time, threading
from contextlib import contextmanager

if __package__:
    from .guide_store import Library, ALL, c
    from .guide_agent import GuideAgent
    from .objective_review import audit
else:
    from guide_store import Library, ALL, c
    from guide_agent import GuideAgent
    from objective_review import audit


class Stop(Exception):
    pass


class Limit(Exception):
    pass


@contextmanager
def exclusive(root):
    import msvcrt

    with (root / "guide-cycle.lock").open("a+b") as f:
        f.seek(0)
        try:
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            yield False
            return
        try:
            yield True
        finally:
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)


class Cycle:
    def __init__(self, root, initial=False):
        self.lib = Library(root)
        self.root = self.lib.root
        self.initial = initial
        self.cancel = threading.Event()
        self.config = GuideAgent(self.root).config
        self.caps = (
            dict(search=155, models=165) if initial else dict(search=40, models=42)
        )
        self.stats = dict(
            started=int(time.time()),
            done=0,
            total=0,
            current="",
            search=0,
            models=0,
            prompt=0,
            completion=0,
            automatic=0,
            review=0,
            steps=0,
            errors=[],
            status="running",
            caps=self.caps,
        )
        self.known = {(r["route"], r["id"]) for r in self.lib.rows()}
        self.pages = {}

    def check(self):
        if self.cancel.is_set() or self.lib.get("stop", False):
            raise Stop()

    def tick(self):
        self.check()
        self.stats["heartbeat"] = int(time.time())
        self.lib.put(run=self.stats)

    def charge(self, kind):
        if self.stats[kind] >= self.caps[kind]:
            raise Limit()
        self.stats[kind] += 1
        self.tick()

    def usage(self, data):
        n = c.model.tokens(data)
        if n:
            self.stats["prompt"] += n[0]
            self.stats["completion"] += n[1]

    def error(self, p, ex):
        msg = str(ex) if isinstance(ex, c.src.Problem) else "原站数据不完整"
        if msg.startswith("DeepSeek 本月"):
            self.stats["message"] = msg
            raise Limit()
        if msg in ("HTTP 401", "HTTP 402") and "DeepSeek" in self.stats["current"]:
            raise c.src.Problem(c.model.service_error(ex))
        if len(self.stats["errors"]) < 40:
            self.stats["errors"].append([p["name"], msg[:85]])

    def page(self, v):
        if v["id"] not in self.pages:
            time.sleep(0.35)
            page = c.read(v, self.cancel, chapters=True)
            if page.get("chapterWarning") and len(self.stats["errors"]) < 40:
                self.stats["errors"].append(
                    [page["title"][:45], page.pop("chapterWarning")]
                )
            self.pages[v["id"]] = page
        return self.pages[v["id"]]

    def process(self, p, r):
        k = p["key"]
        if (k, r["id"]) in self.known:
            return
        self.stats["current"] = "DeepSeek 复核 · " + p["name"]
        row = c.vet(p, r, self.config, self.cancel, self.charge, self.usage)
        if not row:
            return
        steps = self.missing(k, r["lang"])
        if steps and r.get("passages"):
            self.stats["current"] = "DeepSeek 定位步骤 · " + p["name"]
            try:
                found, candidates = c.align(
                    p,
                    r,
                    set(steps) - row["steps"].keys(),
                    self.config,
                    self.cancel,
                    self.charge,
                    self.usage,
                )
                row["steps"].update(found)
                row["possible"].update(candidates)
                row["examined"] = steps
            except c.src.Problem as exc:
                self.error(p, exc)
                row["issues"].append("未能核实分步内容")
        self.check()
        state = self.lib.insert(k, row)
        self.known.add((k, row["id"]))
        if state:
            self.stats["automatic" if state == "auto" else "review"] += 1
            if state == "auto":
                self.stats["steps"] += len(row["steps"])
        self.tick()
        return state

    def missing(self, key, lang):
        return self.lib.gaps(chinese=lang == "中文").get(key, {}).get("steps", [])

    def search(self, p, lang):
        alt = None
        target_slot = None
        if p.get("general"):
            alt = (
                "命运2 " + p["general"][2] + " 攻略 lang:zh"
                if lang == "中文"
                else "Destiny 2 " + p["general"][3] + " guide lang:en"
            )
        elif p.get("steps") and not self.initial:
            missing = set(self.missing(p["key"], lang))
            goals = list(
                dict.fromkeys(
                    (
                        c.english_goal(s)
                        if lang == "英文"
                        else s.get("objective") or s["text"]
                    )
                    or s["text"]
                    for s in p["steps"]
                    if s["id"] in missing
                )
            )
            if goals:
                # Use completed queries instead of wall-clock week parity. A
                # route seen every six weeks must still visit every objective.
                target_slot = "goal." + lang + "." + p["key"]
                cursor = self.lib.get(target_slot, 0)
                slot = (cursor if type(cursor) is int else 0) % len(goals)
                target = goals[slot].splitlines()[0][:75]
                route = c.ROUTE_TASKS["path-" + p["key"]]
                if lang == "中文":
                    scope = route[2] if p["category"] == "解谜" else p["name"]
                    alt = f"命运2 {scope} {target} {p['category']} 攻略 流程 lang:zh"
                else:
                    scope = route[3] if p["category"] == "解谜" else c.target(p, lang)
                    detail = target if re.search("[a-zA-Z]{3}", target) else ""
                    alt = f"Destiny 2 {scope} {detail} walkthrough guide lang:en"
        results = c.collect(
            self.root, p, lang, self.config, self.cancel, self.charge, alt
        )
        if target_slot and not self.cancel.is_set():
            self.lib.put(**{target_slot: slot + 1})
        return results

    def extend_known(self, p, lang, gaps):
        # A route can acquire objectives long after the original work was reviewed.
        k = p["key"]
        attempts = 0
        for row in self.lib.rows():
            if (
                row["route"] != k
                or row["state"] not in ("auto", "manual")
                or row["lang"] != lang
            ):
                continue
            wanted = set(gaps).difference(
                row["steps"],
                row["possible"],
                row.get("examined", []),
                row.get("dismissed", []),
            )
            if not wanted:
                continue
            self.check()
            if attempts >= 2:
                return
            attempts += 1
            self.stats["current"] = "原站复查 · " + p["name"]
            work = self.page(row)
            if not work or any(
                work.get(key) != row.get(key)
                for key in ("id", "title", "published", "author", "lang")
            ):
                return
            if not work.get("passages"):
                continue
            self.stats["current"] = "DeepSeek 复核新步骤 · " + p["name"]
            fixed, maybe = c.align(
                p, work, wanted, self.config, self.cancel, self.charge, self.usage
            )
            self.check()
            self.stats["steps"] += self.lib.extend(k, row["id"], wanted, fixed, maybe)
            self.tick()
            return

    def scan_one(self, p):
        k = p["key"]
        ok = False
        for lang in ["中文", "英文"]:
            if lang == "英文":
                gap = self.lib.gaps().get(k, {})
                # English is a targeted supplement. Keep refreshing Chinese coverage even for filled pages.
                if not (p.get("english") or p.get("parent") or p.get("general")):
                    continue
                if not p.get("general") and not (gap.get("steps") or gap.get("page")):
                    continue
            if p.get("steps"):
                gaps = self.missing(k, lang)
                if gaps:
                    try:
                        self.extend_known(p, lang, gaps)
                        if lang == "英文" and not self.lib.gaps().get(k, {}).get(
                            "steps"
                        ):
                            return True
                    except (
                        c.src.Problem,
                        ValueError,
                        TypeError,
                        KeyError,
                        AttributeError,
                    ) as exc:
                        self.error(p, exc)
            self.stats["current"] = "DeepSeek 搜索 · " + p["name"] + " · " + lang
            self.tick()
            try:
                rows = self.search(p, lang)
                ok = True
            except (c.src.Problem, ValueError, TypeError) as exc:
                self.error(p, exc)
                continue
            considered = 0
            unseen = [
                v
                for v in rows
                if v["id"] not in p["refs"] and (k, v["id"]) not in self.known
            ]
            for v in unseen[:6]:
                self.check()
                self.stats["current"] = "原站核验 · " + p["name"]
                try:
                    r = self.page(v)
                    if not c.summary(p, r):
                        continue
                    considered += 1
                    state = self.process(p, r)
                    if state == "auto" and not self.missing(k, lang):
                        return True
                except (
                    c.src.Problem,
                    ValueError,
                    AttributeError,
                    TypeError,
                    KeyError,
                ) as exc:
                    self.error(p, exc)
                if considered >= (3 if lang == "中文" else 1):
                    break
        return ok

    def plan(self):
        gaps = self.lib.gaps()
        visits = self.lib.visits()
        if self.initial:
            return list(gaps)
        zh = self.lib.gaps(chinese=True)
        buckets = [
            sorted(
                (k for k in ALL if k in gaps),
                key=lambda k: (
                    visits.get(k, 0),
                    0 if gaps[k]["steps"] else 1 if gaps[k]["page"] else 2,
                    0 if ALL[k]["category"] in ("地牢", "突袭", "解谜") else 1,
                ),
            ),
            sorted(
                (k for k in ALL if k.startswith("topic-")),
                key=lambda k: visits.get(k, 0),
            ),
            sorted(
                (k for k in c.PAGES if k not in gaps and k in zh),
                key=lambda k: (
                    visits.get(k, 0),
                    bool(ALL[k].get("old")),
                    -len(zh[k]["steps"]),
                ),
            ),
            sorted(
                (k for k in c.PAGES if k not in gaps and k not in zh),
                key=lambda k: visits.get(k, 0),
            ),
        ]
        out = []
        # Prioritise hard gaps. Reuse vacant slots for Chinese chapters and
        # keep room for topics and refreshing pages that already have Chinese.
        for n in range(5):
            for order in (
                (0, 2, 3),
                (0, 2, 3),
                (1, 2, 3, 0),
                (2, 3, 0) if n % 2 == 0 else (3, 2, 0),
            ):
                bucket = next((buckets[i] for i in order if buckets[i]), None)
                if bucket:
                    out.append(bucket.pop(0))
        return out

    def run(self, force=False):
        with exclusive(self.root) as available:
            if not available:
                return False
            if not force and (
                not self.lib.get("enabled", False)
                or time.time() < self.lib.get("next", 0)
            ):
                return False
            if __package__:
                from .guide_schedule import monday
            else:
                from guide_schedule import monday
            s = self.stats
            self.known.update((r["route"], r["id"]) for r in self.lib.rows())
            # Reserve the slot before any network request, including across app crashes.
            s["heartbeat"] = int(time.time())
            self.lib.put(
                stop=False,
                run=s,
                next=int(monday().timestamp()) if self.lib.get("enabled", False) else 0,
            )
            try:
                if not c.model.is_deepseek(self.config) or not self.config.get("key"):
                    raise c.src.Problem("请配置 DeepSeek 官方密钥")
                c.model.check_deepseek(self.config)
                plan = self.plan()
                s["total"] = len(plan)
                self.tick()
                for k in plan:
                    self.check()
                    # A persistently unavailable host must not monopolize future slots.
                    if self.scan_one(ALL[k]):
                        s["done"] += 1
                    self.lib.visit(k)
                    self.tick()
                s["status"] = (
                    "complete"
                    if s["done"] == s["total"]
                    else "partial" if s["done"] else "error"
                )
            except Stop:
                s["status"] = "stopped"
            except Limit:
                s["status"] = "limited"
            except c.src.Problem as exc:
                s.update(status="error", message=str(exc))
            except Exception as exc:
                s.update(status="error", message="运行中断 · " + type(exc).__name__)
            finally:
                if s["status"] != "stopped":
                    try:
                        report = audit(self.lib)
                        if report.get("error"):
                            s["errors"].append(["目标词条", report["error"]])
                        else:
                            s["objectives"] = dict(
                                changed=len(report["changes"]),
                                warnings=len(report["warnings"]),
                                baseline=not report["previous"],
                            )
                    except Exception:
                        s["errors"].append(["目标词条", "本地复核未完成"])
                now = int(time.time())
                s.update(finished=now, current="")
                next_run = int(monday().timestamp())
                if not self.lib.get("enabled", False):
                    next_run = 0
                self.lib.put(
                    run=s,
                    next=next_run,
                    history=([s] + self.lib.get("history", []))[:12],
                )
            return True
