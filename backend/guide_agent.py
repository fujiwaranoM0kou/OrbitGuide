"""Bounded, read-only guide discovery. Catalog changes are never committed by this pilot."""

import json
import math
import os
import re
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

if __package__:
    from . import guide_sources as sources, guide_model as model
    from .guide_topics import (
        BY_ID,
        ROUTE_TASKS,
        TASKS,
        rank,
        classify,
        GUIDE,
        WORD,
        relevant,
        evidence,
    )
    from .oauth_native import Problem, protected_read, protected_write
else:
    import guide_sources as sources, guide_model as model
    from guide_topics import (
        BY_ID,
        ROUTE_TASKS,
        TASKS,
        rank,
        classify,
        GUIDE,
        WORD,
        relevant,
        evidence,
    )
    from oauth_native import Problem, protected_read, protected_write

DATA = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1])) / "src/data"


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def catalog():
    rows = {}
    for n in ("videos", "articles", "routes"):
        data = json.loads((DATA / (n + ".json")).read_text("utf-8"))
        for item in (data["extra"] if n == "routes" else data):
            row = sources.canonical(item.get("video") or item["url"])
            if not row or row["id"] != item["id"]:
                raise Problem("内置攻略原链与编号不符")
            rows[row["id"]] = dict(
                row,
                title=item["title"],
                published=item["published"],
                author=item.get("author", ""),
                tags=item.get("tags", []),
                category=item["category"],
            )
    return rows


def same_title(a, b):
    def key(s):
        return re.sub(r"[\W_]+", "", sources.clean(s).casefold())

    return key(a) == key(b)


def get_plan(opts):
    tasks = opts.get("topics")
    if (
        isinstance(tasks, list)
        and len(tasks) == 1
        and isinstance(tasks[0], str)
        and tasks[0] in ROUTE_TASKS
    ):
        return [ROUTE_TASKS[tasks[0]]]
    if (
        not isinstance(tasks, list)
        or not tasks
        or len(tasks) > len(TASKS)
        or any(not isinstance(k, str) or k not in BY_ID for k in tasks)
    ):
        raise Problem("请先选择检索方向")
    return [t for t in TASKS if t[0] in tasks]


class Stopped(Exception):
    pass


class Pilot:
    def __init__(self, config, opts, cancel, progress):
        self.plan = get_plan(opts)
        self.config = config
        self.cancel = cancel
        self.progress = progress
        self.originals = catalog()
        self.english = opts.get("english") is True
        self.ai = opts.get("ai") is True
        self.engine = opts.get("engine", "Tavily" if opts.get("tavily") is True else "")
        if self.engine not in ("", "Tavily", "DeepSeek"):
            raise Problem("请选择支持的补搜来源")
        if self.ai and not config.get("key"):
            raise Problem("模型尚未配置")
        if self.engine == "DeepSeek" and not (
            model.is_deepseek(config) and config.get("key")
        ):
            raise Problem("请先配置 DeepSeek 官方密钥")
        if self.engine == "Tavily" and not config.get("tavily"):
            raise Problem("Tavily 尚未配置")
        self.cap = opts.get("cap", 10)
        if type(self.cap) is not int or not 1 <= self.cap <= 30:
            raise Problem("模型调用上限为 1 至 30 次")
        self.usage = dict(
            pages=0,
            search=0,
            credits=0,
            models=0,
            prompt=0,
            completion=0,
            unknown=0,
            unknownSearch=0,
        )
        self.report = dict(
            started=now(),
            rows=[],
            tasks=[],
            errors=[],
            usage=self.usage,
            seen=0,
            merged=0,
            checked=0,
            excluded=0,
            plan=[t[0] for t in self.plan],
            english=self.english,
            model=config["model"] if self.ai else "",
            engine=self.engine,
            tavily=self.engine == "Tavily",
        )
        self.found = {}
        self.cache = {}
        self.sightings = set()
        self.last = {}
        self.failed = set()
        self.incomplete_cn = False

    def check(self):
        if self.cancel.is_set():
            raise Stopped()

    def tick(self, msg):
        self.check()
        self.progress(
            dict(
                label=msg,
                done=len(self.report["tasks"]),
                total=len(self.plan),
                pages=self.usage["pages"],
                models=self.usage["models"],
                found=len(self.found),
            )
        )

    def error(self, site, label, exc):
        self.check()
        self.report["errors"].append(dict(site=site, task=label, reason=str(exc)))
        if str(exc) in ("HTTP 403", "HTTP 429", "HTTP 401", "HTTP 412"):
            self.failed.add(site)

    def throttle(self, site):
        self.check()
        if site in self.failed:
            raise Problem("本轮已暂停该来源")
        if self.cancel.wait(max(0, self.last.get(site, 0) + 0.85 - time.monotonic())):
            raise Stopped()
        self.last[site] = time.monotonic()
        self.usage["pages"] += 1

    def search(self, site, q, label):
        if site in self.failed:
            return [], False
        try:
            self.tick("检索 · " + site + " · " + label)
            self.throttle(site)
            return sources.discover(site, q, self.cancel), True
        except Problem as exc:
            self.error(site, label, exc)
            return [], False

    def extra_search(self, task, english):
        if not self.engine or self.engine in self.failed:
            return []
        self.tick(self.engine + " 补搜 · " + task[1])
        self.usage["search"] += 1
        self.usage["unknownSearch"] += 1
        try:
            q = (
                "Destiny 2 " + task[3] + " guide"
                if english
                else "命运2 " + task[2] + " 攻略"
            )
            rows, cost = model.lookup(q, english, self.config, self.cancel, self.engine)
            if self.engine == "DeepSeek":
                self.usage["unknownSearch"] -= 1
            elif (
                type(cost) in (float, int) and math.isfinite(cost) and 0 <= cost < 10000
            ):
                self.usage["credits"] += cost
                self.usage["unknownSearch"] -= 1
            return rows
        except Problem as exc:
            self.failed.add(self.engine)
            if self.engine == "DeepSeek":
                if str(exc) in ("HTTP 401", "HTTP 402", "HTTP 429"):
                    self.failed.add("模型")
                exc = Problem(model.service_error(exc))
            self.error(self.engine, task[1], exc)
            return []

    def review(self, row, task):
        if not self.ai or "模型" in self.failed or self.usage["models"] >= self.cap:
            return
        self.tick("核对标签 · " + task[1])
        self.usage["models"] += 1
        self.usage["unknown"] += 1
        try:
            data, fields = model.chat(self.config, row, task[1], self.cancel)
            usage = model.tokens(data)
            if usage is not None:
                self.usage["prompt"] += usage[0]
                self.usage["completion"] += usage[1]
                self.usage["unknown"] -= 1
            row["ai"] = model.verdict(data, fields, row["tags"])
            if row["ai"]["verdict"] != "相关":
                row["reasons"].append("模型复核 · " + row["ai"]["verdict"])
        except Problem as exc:
            self.failed.add("模型")
            if model.is_deepseek(self.config):
                if str(exc) in ("HTTP 401", "HTTP 402", "HTTP 429"):
                    self.failed.add("DeepSeek")
                exc = Problem(model.service_error(exc))
            self.error("模型", task[1], exc)
            row["reasons"].append("模型核验未通过")
        if row["reasons"]:
            row["status"] = "review"

    def verify(self, item, task):
        key = item["id"]
        site = item["site"]
        if key not in self.cache:
            self.tick("核实原作 · " + item["title"][:36])
            self.cache[key] = None
            try:
                self.throttle(site)
                page = sources.request(item["url"], cancel=self.cancel)
                self.check()
                self.cache[key] = sources.read_work(item, page)
                self.report["checked"] += 1
            except Problem as exc:
                self.error(site, item["title"][:60], exc)
        src = self.cache[key]
        if not src:
            return None
        info = classify(task, src)
        if not info:
            self.report["excluded"] += 1
            return False
        return dict(src, **info)

    def collect(self, task, rows, english=False):
        unique = {}
        for src in rows:
            key = src["id"]
            score = rank(task, src["title"])
            if not score:
                continue
            if key in self.sightings:
                self.report["merged"] += 1
            self.sightings.add(key)
            if task[0] == "edge" and src["medium"] == "图文":
                score += 25
            if task[0] == "gambit" and "反入侵" in src["title"]:
                score += 4
            if key not in unique or score > unique[key][0]:
                unique[key] = (score, src)
        if not english:
            for key, old in self.originals.items():
                text = " ".join([old["title"], *old["tags"]])
                if (
                    key not in unique
                    and relevant(task, evidence(dict(old, keywords=old["tags"]), task))
                    and (task[0] != "weapon" or old["category"] == "武器")
                ):
                    unique[key] = (rank(task, text), old)
        self.report["seen"] = len(self.sightings)
        quality = False
        count = 0
        blocked = False
        wanted = task[5].split()
        for _, item in sorted(unique.values(), key=lambda pair: -pair[0]):
            self.check()
            key = item["id"]
            old = self.originals.get(key)
            if old and same_title(item["title"], old["title"]):
                if not relevant(task, evidence(dict(old, keywords=old["tags"]), task)):
                    continue
                row = dict(
                    old,
                    status="known",
                    reasons=["已有相同作品编号"],
                    evidence={},
                    category=old["category"],
                )
            else:
                if count >= (1 if english else 3):
                    continue
                count += 1
                row = self.verify(item, task)
                if row is False:
                    continue
                if row is None:
                    blocked = True
                    continue
                if old:
                    row.update(
                        status="known",
                        reasons=[
                            (
                                "同一作品 · 标题有变化"
                                if not same_title(row["title"], old["title"])
                                else "已有相同作品编号"
                            )
                        ],
                    )
                elif key not in self.found:
                    self.review(row, task)
                    if self.ai and not row.get("ai") and row["status"] == "ready":
                        row.update(status="review", reasons=["本轮未获得模型核验"])
            if key not in self.found:
                row["tasks"] = []
                self.found[key] = row
            kept = self.found[key]
            if task[0] not in kept["tasks"]:
                kept["tasks"].append(task[0])
            if (
                kept["status"] == "ready"
                and row["status"] == "ready"
                or (
                    row["status"] == "known"
                    and not task[6]
                    and all(WORD[k].search(row["title"]) for k in wanted)
                    and re.search(GUIDE, row["title"], re.I)
                    and (task[0] != "edge" or row["medium"] == "图文")
                )
            ):
                quality = True
        return quality, blocked

    def scan(self):
        shared = []
        english = None
        for site in (sources.VG, sources.GS):
            rows, ok = self.search(site, "", "命运 2 专题")
            shared += rows
            self.incomplete_cn |= not ok
        for task in self.plan:
            self.check()
            rows, ok = self.search(sources.BILI, task[2], task[1])
            found, blocked = self.collect(
                task, shared + rows + self.extra_search(task, False)
            )
            state = "中文已有直接匹配" if found else "缺少完整依据"
            if not found and self.english:
                if (
                    not ok
                    or self.incomplete_cn
                    or blocked
                    or self.engine in self.failed
                ):
                    state = "中文来源未核实，暂缓补搜"
                else:
                    if english is None:
                        english = self.search(sources.EN, "", "英文攻略目录")
                    en, success = english
                    other = self.extra_search(task, True)
                    self.collect(task, en + other, True)
                    state = "已补搜英文" if success or other else "英文来源未核实"
            related = [r for r in self.found.values() if task[0] in r["tasks"]]
            self.report["tasks"].append(
                dict(
                    id=task[0],
                    state=state,
                    total=len(related),
                    new=sum(r["status"] != "known" for r in related),
                    foreign=sum(r["lang"] == "英文" for r in related),
                )
            )
        self.check()
        if not self.sightings and self.report["errors"] and not self.report["checked"]:
            raise Problem("本轮未核实任何作品，请检查来源连接。已保留上次预览")
        self.report["rows"] = sorted(
            (
                dict((k, v) for k, v in row.items() if k not in ("keywords", "note"))
                for row in self.found.values()
            ),
            key=lambda r: r.get("published", ""),
            reverse=True,
        )
        self.report["finished"] = now()
        return self.report


class GuideAgent:
    def __init__(self, root):
        self.path = root / "guide-services.bin"
        self.output = root / "guide-preview.json"
        self.lock = threading.RLock()
        self.cancel = threading.Event()
        self.busy = False
        self.progress = None
        self.failure = ""
        self.config = {}
        self.report = None
        try:
            self.config = protected_read(self.path)
        except Problem:
            self.failure = "本机服务配置读取失败，请重新配置"
        if self.output.exists():
            try:
                self.report = json.loads(self.output.read_text("utf-8"))
            except (OSError, ValueError):
                self.failure = "上次预览报告读取失败"

    def run(self, pilot):
        try:
            result = pilot.scan()
            with self.lock:
                pilot.check()
                tmp = self.output.with_suffix(".tmp")
                tmp.write_text(json.dumps(result, ensure_ascii=False), "utf8")
                os.replace(tmp, self.output)
                self.report = result
        except Stopped:
            self.failure = "已停止，未覆盖上次预览"
        except Problem as exc:
            self.failure = str(exc)
        except Exception:
            self.failure = "检索或写入报告失败，未覆盖上次预览"
        finally:
            with self.lock:
                self.busy = False
                self.progress = None

    def update(self, progress):
        with self.lock:
            self.progress = progress

    def rpc(self, opts):
        if opts.get("action") == "verify":
            with self.lock:
                if self.busy:
                    raise Problem("正在检索，请稍后再试")
                previous = self.config
                checked = model.configure(previous, opts)
            model.check_deepseek(checked)
        with self.lock:
            action = opts.get("action")
            if action == "cancel":
                self.cancel.set()
            elif action != "state":
                if self.busy:
                    raise Problem("正在检索，请稍后再试")
                if action in ("save", "verify"):
                    if action == "verify" and previous is not self.config:
                        raise Problem("配置已变更，请重新验证")
                    value = (
                        checked
                        if action == "verify"
                        else model.configure(self.config, opts)
                    )
                    protected_write(self.path, value)
                    self.config = value
                elif action == "clear":
                    self.path.unlink(missing_ok=True)
                    self.config = {}
                elif action == "run":
                    self.cancel.clear()
                    pilot = Pilot(self.config, opts, self.cancel, self.update)
                    self.busy = True
                    threading.Thread(
                        target=self.run, args=(pilot,), daemon=True
                    ).start()
                else:
                    raise Problem("不支持的预览操作")
                self.failure = ""
            return dict(
                tasks=[dict(id=t[0], label=t[1], query=t[2]) for t in TASKS],
                settings=dict(
                    deepseek=model.is_deepseek(self.config),
                    officialModels=model.DEEPSEEK_MODELS,
                    url=self.config.get("url", ""),
                    model=self.config.get("model", ""),
                    hasKey=bool(self.config.get("key")),
                    hasSearch=bool(self.config.get("tavily")),
                ),
                busy=self.busy,
                progress=self.progress,
                failure=self.failure,
                report=None if self.busy else self.report,
            )
