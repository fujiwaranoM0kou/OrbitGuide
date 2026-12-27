"""Read-only rechecks of accepted public guide sources. No discovery or model calls."""

from datetime import date
import re
import sqlite3
import threading
import time
from urllib.parse import urlsplit, unquote
from functools import lru_cache
import hashlib

if __package__:
    from .guide_agent import catalog
    from .guide_store import ALL, Library, c
else:
    from guide_agent import catalog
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


# Section addresses are only sourced from the shipped route index. Custom
# imports must pass the stricter work-ID check below, never this whitelist.
SECTION_HOSTS = set("""progametalk.com www.shacknews.com safemoond2.com thepsychdr.com
d2.destinygamewiki.com www.destinypedia.com www.destructoid.com dotesports.com
www.gamepur.com destiny.wiki thegamepost.com www.endgamexpress.com www.polygon.com
www.highgroundgaming.com primagames.com www.111cn.net www.vgover.com
gamerjournalist.com www.gameskinny.com www.keengamer.com www.gfinityesports.com
culturedvultures.com www.gamersky.com www.9game.cn www.3dmgame.com""".split())


@lru_cache(maxsize=1)
def bundled():
    works = {}
    for key, row in catalog().items():
        works[key] = dict(
            id=key,
            title=row["title"],
            url=row["url"],
            site=row["site"],
            published=row["published"],
            routes=[],
            origin="内置",
        )
    for p in c.PAGES.values():
        for key in p["refs"]:
            if key in works and p["name"] not in works[key]["routes"]:
                works[key]["routes"].append(p["name"])
        for step in p["steps"]:
            main = step.get("section") or {}
            for ptr in (main, main.get("other")):
                if not ptr:
                    continue
                address = urlsplit(ptr["url"])
                if address.netloc in ("www.bilibili.com", "www.youtube.com"):
                    base = c.canonical(ptr["url"])
                    if not base:
                        continue
                    key = base["id"]
                    entry = works.setdefault(
                        key,
                        dict(
                            id=key,
                            title=p["name"] + " · " + base["site"],
                            url=base["url"],
                            site=base["site"],
                            published="",
                            routes=[],
                            origin="内置",
                            onlyChapter=True,
                        ),
                    )
                elif (
                    address.netloc in SECTION_HOSTS
                    and address.scheme == "https"
                    and not address.query
                    and address.fragment
                    and "\\" not in address.path
                ):
                    address = address._replace(fragment="").geturl()
                    key = "section-" + hashlib.sha256(address.encode()).hexdigest()[:24]
                    entry = works.setdefault(
                        key,
                        dict(
                            id=key,
                            title=p["name"] + " · " + ptr.get("site", ""),
                            url=address,
                            site=ptr.get("site", ""),
                            published="",
                            routes=[],
                            origin="内置章节",
                            anchors=[],
                        ),
                    )
                    if ptr["url"] not in entry["anchors"]:
                        entry["anchors"].append(ptr["url"])
                else:
                    continue
                if p["name"] not in entry["routes"]:
                    entry["routes"].append(p["name"])
    return works


def check_sections(work, cancel):
    source = bundled().get(work["id"])
    if not source or source.get("url") != work["url"] or not source.get("anchors"):
        return _problem("")
    raw = c.src.request(source["url"], cancel=cancel, limit=5500000)
    soup = c.BeautifulSoup(raw, "html.parser")
    if not soup.title or not (soup.body or soup.select_one(".Mid2L_con")):
        return _problem("")
    text = re.sub(r"\s+", "", soup.get_text(" ", strip=True)).casefold()
    if not text or "�" in text[:250]:
        return _problem("")
    missing = []
    for url in source["anchors"]:
        frag = urlsplit(url).fragment
        if ":~:text=" in frag:
            key = unquote(frag.split(":~:text=", 1)[-1].split("&")[0])
            matches = all(
                re.sub(r"\s+", "", part).casefold() in text
                for part in key.split(",")
                if part
            )
        else:
            anchor = unquote(frag)
            matches = bool(
                soup.find(id=anchor) or soup.find("a", attrs={"name": anchor})
            )
        if not matches:
            missing.append(url)
    if missing:
        return dict(
            kind="fragment",
            reason=f"{len(missing)} / {len(source['anchors'])} 个定位在静态页面未找到。可能受动态加载或原站改版影响。",
            anchor=source["anchors"].index(missing[0]),
        )
    return dict(kind="ok")


def check(work, cancel):
    try:
        if work.get("anchors"):
            return check_sections(work, cancel)
        base = c.canonical(work["url"]) or c.src.canonical(work["url"])
        if not base or base["id"] != work["id"]:
            return dict(kind="unknown", reason="原作地址与入库编号不匹配，未发起请求。")
        current = c.read(base, cancel)
        title = c.clean(current["title"], 180)
        if not title or current["id"] != base["id"]:
            return dict(kind="unknown", reason="原站作品编号或标题无法核实。")
        version = _version_check(title, current["published"])
        if not work.get("onlyChapter") and c.norm(title) != c.norm(work["title"]):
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
        if self.lib.get("healthExtended", False):
            for row in self.lib.custom():
                base = c.src.canonical(row.get("url"))
                if (
                    not base
                    or row.get("id") != base["id"]
                    or not isinstance(row.get("title"), str)
                ):
                    continue
                works.setdefault(
                    base["id"],
                    dict(
                        id=base["id"],
                        title=row["title"],
                        site=base["site"],
                        url=base["url"],
                        published=str(row.get("published") or ""),
                        origin="个人",
                        routes=[
                            ALL[k]["name"]
                            for k in row.get("assignments", [])
                            if isinstance(k, str) and k in ALL
                        ],
                    ),
                )
            for key, entry in bundled().items():
                works.setdefault(key, entry)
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
                    warning = {**work, **result}
                    anchors = warning.pop("anchors", [])
                    index = result.get("anchor")
                    if type(index) is int and 0 <= index < len(anchors):
                        warning["url"] = anchors[index]
                    queue.append(warning)
            queue.sort(key=lambda row: row["checked"], reverse=True)
            busy = self._busy()
            if not busy and run.get("status") == "running":
                run["status"] = "interrupted"
            eligible = min(
                (results.get(k, {}).get("checked", 0) + DAY for k in works), default=0
            )
            return dict(
                enabled=self.lib.get("healthEnabled", False) is True,
                extended=self.lib.get("healthExtended", False) is True,
                fresh=sum(
                    1
                    for key in works
                    if results.get(key, {}).get("checked", 0) > int(time.time()) - WEEK
                ),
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
            if not manual and self.lib.get("healthExtended", False):
                due = {
                    key: work
                    for key, work in works.items()
                    if results.get(key, {}).get("checked", 0) <= now - WEEK
                }
                plan = self._plan(due, results, now)
            else:
                plan = self._plan(works, results, now)
            if not plan:
                return
            self._error = ""
            self._cancel.clear()
            run = dict(status="running", started=now, done=0, total=len(plan))
            # Persist the reservation before any request, also across app restarts.
            next_time = now + WEEK
            if self.lib.get("healthExtended", False):
                next_time = max(
                    now + 1800,
                    min(
                        (
                            results.get(key, {}).get("checked", 0) + WEEK
                            for key in works
                            if key not in {w["id"] for w in plan}
                        ),
                        default=next_time,
                    ),
                )
            self.lib.put(healthRun=run, healthNext=next_time)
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
                if run["status"] == "limited":
                    self.lib.put(healthRun=run, healthNext=run["finished"] + DAY)
                else:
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
                    if not detail["enabled"]:
                        self._cancel.set()
            elif action == "extended" and type(detail.get("enabled")) is bool:
                with self._lock:
                    if not detail["enabled"]:
                        self._cancel.set()
                    self.lib.put(healthExtended=detail["enabled"])
            elif action != "state":
                return dict(error="不支持的原作检查操作。")
            return self._state()
        except (sqlite3.Error, OSError, ValueError, TypeError, KeyError):
            return dict(error="无法访问本机攻略检查记录，请稍后重试。")
