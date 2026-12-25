"""Read-only rechecks of accepted public guide sources. No discovery or model calls."""

from datetime import date
import re
import sqlite3
import threading
import time
from urllib.parse import urlsplit

if __package__:
    from .guide_store import ALL, Library, c
else:
    from guide_store import ALL, Library, c


BATCH = 10
GAP = 2
COOLDOWN = 600
DAY = 86400
WEEK = 7 * DAY
EDITIONS = re.compile(
    r"旧版|旧赛季|已过期|已失效|停更|已修复|已削弱|第\s*\d+\s*赛季|适用于\s*20\d\d年|"
    r"(?<![A-Za-z0-9])(?:s(?:eason)?\s*\d{1,3}|(?:patch|版本)\s*\d+\.\d+(?:\.\d+)*)(?!\d)|"
    r"\b(?:outdated|patched|obsolete|deprecated|no longer works)\b",
    re.I,
)
SENSITIVE = re.compile(
    r"配装|装备聚焦|掉落表|周常|限时|神器|(?:武器|装备)推荐|"
    r"\b(?:builds?|weekly|artifact|loot table|rotation|meta|god rolls?)\b",
    re.I,
)


def _version_check(title, published):
    """Suggest a review, never claim that a season or a build has expired."""
    label = EDITIONS.search(title)
    if label:
        return f"标题含「{label[0][:30]}」，请核对适用版本。"
    try:
        age = (date.today() - date.fromisoformat(published)).days
    except (TypeError, ValueError):
        return ""
    if age >= 180 and SENSITIVE.search(title):
        return "配装、掉落或轮换等时效内容已满 180 天，请对照当前版本。"
    return ""


def _problem(message):
    status = re.fullmatch(r"HTTP (\d{3})", message)
    code = int(status[1]) if status else 0
    if code in (404, 410):
        return dict(
            kind="missing", reason=f"原站返回 HTTP {code}，请手动确认页面是否移除。"
        )
    if code in (401, 403, 412, 451):
        return dict(
            kind="restricted", reason=f"HTTP {code} · 原站限制访问，无法确认页面状态。"
        )
    if code == 429:
        return dict(kind="limited", reason="HTTP 429 · 原站限流，已停止本轮检查。")
    if 300 <= code < 400:
        return dict(
            kind="redirect", reason=f"HTTP {code} · 原地址发生跳转，未跟随新地址。"
        )
    text = f"HTTP {code}" if code else "网络或原站资料不足"
    return dict(kind="unknown", reason=f"{text}，暂时无法核实。")


def check(work, cancel):
    base = c.canonical(work["url"])
    if not base or base["id"] != work["id"]:
        return dict(kind="unknown", reason="原作地址与入库编号不匹配，未发起请求。")
    try:
        current = c.read(base, cancel)
        title = c.clean(current["title"], 180)
        if not title or current["id"] != base["id"]:
            return dict(kind="unknown", reason="原站作品编号或标题无法核实。")
        version = _version_check(title, current["published"])
        if c.norm(title) != c.norm(work["title"]):
            return dict(
                kind="renamed",
                reason="原站标题与入库标题不同。",
                current=title,
                version=version,
            )
        if version:
            return dict(kind="version", reason=version)
        return dict(kind="ok")
    except c.src.Problem as exc:
        return _problem(str(exc))
    except (
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
        OverflowError,
        RecursionError,
    ):
        return _problem("")


class GuideHealth:
    """A work can be associated with many routes. Recheck its canonical URL once."""

    def __init__(self, root):
        self.lib = Library(root)
        self._lock = threading.RLock()
        self._cancel = threading.Event()
        self._worker = None
        self._error = ""

    def _works(self):
        works = {}
        for row in self.lib.rows():
            if row["state"] not in ("manual", "auto"):
                continue
            base = c.canonical(row.get("url"))
            work = works.setdefault(
                row["id"],
                dict(
                    id=row["id"],
                    title=row["title"],
                    site=row["site"],
                    published=row["published"],
                    url=base["url"] if base and base["id"] == row["id"] else "",
                    routes=[],
                ),
            )
            work["routes"].append(ALL[row["route"]]["name"])
        return works

    def _busy(self):
        return bool(self._worker and self._worker.is_alive())

    def _state(self):
        with self._lock:
            works = self._works()
            results = self.lib.get("healthResults", {})
            run = self.lib.get("healthRun", {})
            queue = []
            checked = 0
            for key, work in works.items():
                result = results.get(key)
                if not result:
                    continue
                checked += 1
                if result["kind"] != "ok":
                    queue.append({**work, **result})
            queue.sort(key=lambda row: row["checked"], reverse=True)
            busy = self._busy()
            if not busy and run.get("status") == "running":
                run["status"] = "interrupted"
            eligible = min(
                (results.get(k, {}).get("checked", 0) + DAY for k in works), default=0
            )
            return dict(
                enabled=self.lib.get("healthEnabled", False) is True,
                next=self.lib.get("healthNext", 0),
                earliest=max(run.get("started", 0) + COOLDOWN, eligible),
                busy=busy,
                run=run,
                total=len(works),
                checked=checked,
                warnings=queue,
                error=self._error,
                batch=BATCH,
            )

    def _plan(self, works, results, now):
        def last(key):
            return results.get(key, {}).get("checked", 0)

        # Oldest first, interleave origins to avoid a burst on one host.
        sites = {}
        for key in sorted(works, key=last):
            if not last(key) or now - last(key) >= DAY:
                site = urlsplit(works[key]["url"]).netloc
                sites.setdefault(site, []).append(key)
        plan = []
        while sites and len(plan) < BATCH:
            for site in list(sites):
                plan.append(works[sites[site].pop(0)])
                if not sites[site]:
                    del sites[site]
                if len(plan) >= BATCH:
                    break
        return plan

    def _start(self, manual):
        with self._lock:
            if self._busy():
                return
            now = int(time.time())
            if not manual and (
                self.lib.get("healthEnabled", False) is not True
                or now < self.lib.get("healthNext", 0)
            ):
                return
            if now - self.lib.get("healthRun", {}).get("started", 0) < COOLDOWN:
                return
            works = self._works()
            results = {
                k: v for k, v in self.lib.get("healthResults", {}).items() if k in works
            }
            plan = self._plan(works, results, now)
            if not plan:
                return
            self._error = ""
            self._cancel.clear()
            run = dict(status="running", started=now, done=0, total=len(plan))
            # Persist the reservation before any request, also across app restarts.
            self.lib.put(healthRun=run, healthNext=now + WEEK)
            self._worker = threading.Thread(
                target=self._run, args=(plan, results, run), daemon=True
            )
            self._worker.start()

    def _run(self, plan, results, run):
        try:
            for i, work in enumerate(plan):
                if self._cancel.wait(GAP if i else 0):
                    run["status"] = "stopped"
                    break
                result = check(work, self._cancel)
                if self._cancel.is_set():
                    run["status"] = "stopped"
                    break
                results[work["id"]] = dict(result, checked=int(time.time()))
                run["done"] += 1
                self.lib.put(healthResults=results, healthRun=run)
                if result["kind"] == "limited":
                    run["status"] = "limited"
                    break
            else:
                run["status"] = "complete"
        except Exception:
            run["status"] = "error"
            self._error = "本轮检查中断，已保存的检查结果仍可使用。"
        finally:
            run["finished"] = int(time.time())
            try:
                self.lib.put(healthRun=run)
            except (sqlite3.Error, OSError):
                self._error = "无法保存本轮检查状态。"

    def run_loop(self, stop):
        if stop.wait(30):
            self._cancel.set()
            return
        while not stop.is_set():
            try:
                self._start(False)
            except (sqlite3.Error, OSError, ValueError, TypeError, KeyError):
                self._error = "暂时无法读取本机检查计划。"
            if stop.wait(300):
                self._cancel.set()
                return

    def rpc(self, detail):
        action = detail.get("action") if isinstance(detail, dict) else None
        try:
            if action == "run":
                self._start(True)
            elif action == "stop":
                self._cancel.set()
            elif action == "schedule" and type(detail.get("enabled")) is bool:
                with self._lock:
                    self.lib.put(healthEnabled=detail["enabled"])
            elif action != "state":
                return dict(error="不支持的原作检查操作。")
            return self._state()
        except (sqlite3.Error, OSError, ValueError, TypeError, KeyError):
            return dict(error="无法访问本机攻略检查记录，请稍后重试。")
