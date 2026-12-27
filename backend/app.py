"""星轨 | Separate native WebView2 windows. No game process access required."""

import json
import os
import sys
import threading
import time
import traceback
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit
import webview
import win32api
import win32event
import win32gui
import win32con

if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from personal import Personal, GLOBAL, PERSONAL
from services import Services
import guide_sources
from meter import Meter
from wishlist_update import WishlistUpdate
from manifest_update import ManifestUpdate
from guide_health import GuideHealth
import profile_data
from guide_assistant import assistant_rpc
from hotkeys import DEFAULT, Keys
from hud import HudLayer, set_extended_style
from oauth_native import ACT, receive
from bungie import Account
from guide_agent import GuideAgent, Problem as GuideProblem
from guide_schedule import Weekly, Cycle

BASE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
SMOKE = "--self-test" in sys.argv
ROOT = (
    Path.cwd() / "build/smoke"
    if SMOKE
    else Path(os.environ["LOCALAPPDATA"]) / "OrbitGuide"
)
ROOT.mkdir(exist_ok=True, parents=True)


def read(path, default):
    try:
        return json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return default


def write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
    os.replace(tmp, path)


class Desk:
    def __init__(self):
        self.store = Personal(ROOT)
        self.lock = threading.RLock()
        self.owner = self.store.active()
        self.data = self.store.settings(self.owner)
        self.stop = threading.Event()
        self.ready = threading.Event()
        self.closing = False
        self.keys = Keys(self.command)
        self.data["keys"] = {**DEFAULT, **self.data.get("keys", {})}
        self.keys.error = self.keys.update(self.data["keys"])
        self.panels = HudLayer(self)
        self.locked = False
        self.cmd_lock = threading.RLock()
        self.full_size = None
        self.return_hwnd = None
        self.manifest = ManifestUpdate(ROOT)
        from field_progress import FieldIndex

        self.field_index = FieldIndex(ROOT, self.manifest)
        profile_data.set_active(self.manifest.path("guardian-defs.json.gz"))
        self.guide_health = GuideHealth(ROOT)
        self.account = Account(ROOT, self.account_changed, self.store)
        self.guide_agent = GuideAgent(ROOT)
        self.weekly = Weekly(ROOT, SMOKE)
        self.wishlist = WishlistUpdate(ROOT)
        self.services = Services(self, SMOKE)
        self.exiting = False
        if self.owner != self.account.owner:
            self.reload_state()
        if not SMOKE and (ROOT / "signin.bin").exists():
            self.account.auth.clear()

    def set_hud(self, height):
        with self.cmd_lock:
            hwnd = self.mini.native.Handle.ToInt64()
            x, y, right, bottom = win32gui.GetWindowRect(hwnd)
            if height:
                if not self.full_size:
                    self.full_size = (right - x, bottom - y)
                size = (right - x, min(self.full_size[1], height))
            elif self.full_size:
                size = self.full_size
                self.full_size = None
            else:
                return
            area = win32api.GetMonitorInfo(
                win32api.MonitorFromWindow(hwnd, win32con.MONITOR_DEFAULTTONEAREST)
            )["Work"]
            win32gui.SetWindowPos(
                hwnd,
                0,
                max(area[0], min(x, area[2] - size[0])),
                max(area[1], min(y, area[3] - size[1])),
                *size,
                win32con.SWP_NOACTIVATE | win32con.SWP_NOZORDER
            )

    def set_opacity(self, hwnd):
        value = self.data.get("opacity", 86)
        alpha = (
            round(255 * value / 100)
            if isinstance(value, int) and 50 <= value <= 100
            else 220
        )
        win32gui.SetLayeredWindowAttributes(hwnd, 0, alpha, win32con.LWA_ALPHA)

    def reload_state(self):
        if self.ready.is_set():
            self.panels.hide()
            self.panels.content = {}
        with self.lock:
            self.owner = self.account.owner
            self.data = self.store.settings(self.owner)
            self.data["keys"] = {**DEFAULT, **self.data.get("keys", {})}
            self.panels.reload(self.data.get("hudLayout"))
        if self.ready.is_set():
            for win in (self.main, self.mini):
                self.send(win, "reloadData")

    def account_changed(self):
        if self.owner != self.account.owner:
            self.reload_state()
        if not self.ready.is_set() or self.closing:
            return
        for win in (self.main, self.mini):
            self.send(win, "account")

    def command(self, action, detail=None):
        if not self.ready.wait(6) or self.closing:
            return
        with self.cmd_lock:
            return self._command(action, detail)

    def _command(self, action, detail):
        mini = self.mini
        hwnd = mini.native.Handle.ToInt64()
        if action in ("widgets", "hudEdit", "pin"):
            error = self.panels.action(action, detail)
            if not error and self.panels.visible and win32gui.IsWindowVisible(hwnd):
                self._command("hide", None)
            return error
        if action in ("prev", "next"):
            if win32gui.IsWindowVisible(hwnd):
                self.send(mini, action)
            elif self.panels.visible:
                self.panels.action(action)
            return
        if self.locked or action == "lock":
            if not win32gui.IsWindowVisible(hwnd):
                return
            ex = win32gui.GetWindowLong(hwnd, win32con.GWL_EXSTYLE)
            flags = (
                win32con.WS_EX_LAYERED
                | win32con.WS_EX_TRANSPARENT
                | win32con.WS_EX_NOACTIVATE
            )
            if not self.locked and self.keys.error:
                return
            self.locked = not self.locked and action == "lock"
            if self.locked:
                self.original_ex = ex
                set_extended_style(hwnd, ex | flags)
                self.set_opacity(hwnd)
                if self.return_hwnd and win32gui.IsWindow(self.return_hwnd):
                    try:
                        win32gui.SetForegroundWindow(self.return_hwnd)
                    except Exception:
                        pass
            else:
                win32gui.SetLayeredWindowAttributes(hwnd, 0, 255, win32con.LWA_ALPHA)
                set_extended_style(hwnd, self.original_ex)
            self.send(mini, "lock", self.locked)
            if self.locked:
                return
            if action == "lock":
                action = "unlock"
        if action == "hide" or (action == "toggle" and win32gui.IsWindowVisible(hwnd)):
            self.send(mini, "pause")
            mini.hide()
            if self.return_hwnd and win32gui.IsWindow(self.return_hwnd):
                try:
                    win32gui.SetForegroundWindow(self.return_hwnd)
                except Exception:
                    pass
            return
        if not win32gui.IsWindowVisible(hwnd):
            self.return_hwnd = win32gui.GetForegroundWindow()
            mini.show()
        win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0, 0, 0, 3)
        try:
            win32gui.SetForegroundWindow(hwnd)
        except Exception:
            pass
        self.send(mini, action, detail)

    def send(self, win, action, detail=None):
        if not self.closing:
            win.run_js(
                "window.orbitEvent?.("
                + json.dumps(action)
                + ","
                + json.dumps(detail)
                + ")"
            )

    def exit(self):
        self.exiting = True
        self.main.destroy()

    def close(self):
        if (
            not self.exiting
            and not SMOKE
            and not self.closing
            and self.services.tray.active
            and self.services.prefs["tray"]
        ):
            self.main.hide()
            return False
        if not self.closing:
            self.closing = True
            self.stop.set()
            self.services.tray.close()
            self.manifest.cancel()
            self.guide_agent.cancel.set()
            self.account.close()
            self.keys.close()
            self.panels.close()
            self.mini.destroy()

    def close_mini(self):
        if not self.closing:
            threading.Thread(target=self.command, args=("hide",), daemon=True).start()
            return False

    def start(self):
        for win in (self.main, self.mini):
            win.events.loaded.wait(30)
        self.ready.set()
        if SMOKE:
            report = {}
            try:
                for win, label in [(self.main, "main"), (self.mini, "mini")]:
                    for _ in range(80):
                        if win.evaluate_js("!!window.orbitEvent"):
                            break
                        time.sleep(0.25)
                    report[label] = win.evaluate_js(
                        "document.body.innerText.slice(0,450)"
                    )
                from wishlist import aegis, index
                from guide_agent import catalog

                report["discovery"] = [
                    len(catalog()),
                    len(self.guide_agent.rpc({"action": "state"})["tasks"]),
                ]

                report["wishlist"] = [
                    index()[0]["positive"],
                    index()[0]["negative"],
                    len(aegis()),
                ]
                report["keys"] = dict(self.keys.bound.values())
                self.command("search")
                time.sleep(0.35)
                self.mini.evaluate_js("""(() => {
                    const input = document.querySelector('.global input');
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'加拉尔号角');
                    input.dispatchEvent(new Event('input', {bubbles:true}));
                })()""")
                for _ in range(15):
                    time.sleep(0.2)
                    report["search"] = self.mini.evaluate_js(
                        "document.querySelector('.searchlist strong')?.innerText || ''"
                    )
                    if "加拉尔号角" in report["search"]:
                        break
                self.command("open", "a-4184168210")
                for _ in range(40):
                    time.sleep(0.1)
                    if self.mini.evaluate_js(
                        "!!document.querySelector('.perkOptions button')"
                    ):
                        break
                self.mini.evaluate_js(
                    "Array.from(document.querySelectorAll('.perkOptions button'))"
                    ".find(b=>b.innerText.includes('动能震颤'))?.click()"
                )
                time.sleep(0.2)
                report["perk"] = self.mini.evaluate_js(
                    "document.querySelector('.perkText')?.innerText || ''"
                )
                self.send(self.main, "open", "path-salvations-edge")
                self.command("open", "path-salvations-edge")
                for _ in range(20):
                    time.sleep(0.1)
                    if self.mini.evaluate_js(
                        "!!document.querySelector('.path-objective')"
                    ):
                        break
                hwnd = self.mini.native.Handle.ToInt64()

                def height():
                    rect = win32gui.GetWindowRect(hwnd)
                    return rect[3] - rect[1]

                def click_label(text):
                    self.mini.evaluate_js(
                        "Array.from(document.querySelectorAll('.path-reader button')).find(b=>b.innerText.includes('"
                        + text
                        + "'))?.click()"
                    )
                    time.sleep(0.38)

                dims = [height()]
                click_label("精简")
                dims.append(height())
                self.command("lock")
                self.command("next")
                time.sleep(0.28)
                report["hudStep"] = self.mini.evaluate_js(
                    "document.querySelector('.path-objective p')?.innerText||''"
                )
                report["mainStep"] = self.main.evaluate_js(
                    "document.querySelector('.path-objective p')?.innerText||''"
                )
                report["hudLock"] = bool(
                    win32gui.GetWindowLong(hwnd, win32con.GWL_EXSTYLE)
                    & win32con.WS_EX_TRANSPARENT
                )
                self.command("lock")
                click_label("展开")
                dims.append(height())
                report["hudSize"] = dims
                self.command("open", "vg-146098")
                time.sleep(0.7)
                report["visible"] = win32gui.IsWindowVisible(
                    self.mini.native.Handle.ToInt64()
                )
                report["opened"] = self.mini.evaluate_js(
                    "document.body.innerText.slice(0,350)"
                )
                self.command("lock")
                report["locked"] = bool(
                    win32gui.GetWindowLong(
                        self.mini.native.Handle.ToInt64(), win32con.GWL_EXSTYLE
                    )
                    & win32con.WS_EX_TRANSPARENT
                )
                self.command("prev")
                time.sleep(0.25)
                import ctypes as ct

                next_id = next(
                    (
                        n
                        for n, (action, _) in self.keys.bound.items()
                        if action == "next"
                    ),
                    0,
                )
                ct.windll.user32.PostThreadMessageW(self.keys.tid, 0x0312, next_id, 0)
                time.sleep(0.5)
                self.command("lock")
                report["unlocked"] = not self.locked
                report["next"] = self.mini.evaluate_js(
                    "document.body.innerText.slice(0,350)"
                )
                self.command("hide")
                report["hidden"] = not win32gui.IsWindowVisible(
                    self.mini.native.Handle.ToInt64()
                )
                report["atlas"] = self.main.evaluate_js("document.body.dataset.atlas")
                self.main.evaluate_js(
                    "Array.from(document.querySelectorAll('nav button')).find(b=>b.innerText.includes('攻略更新')).click()"
                )
                for _ in range(35):
                    time.sleep(0.1)
                    if self.main.evaluate_js("!!document.querySelector('.wk .wkHero')"):
                        break
                report["weekly"] = self.main.evaluate_js(
                    "Array.from(document.querySelectorAll('.wkMetrics strong')).map(b=>b.innerText)"
                )
                report["health"] = self.main.evaluate_js(
                    "!!document.querySelector('.guideHealth')"
                )
                if "--weekly-check" in sys.argv:
                    self.main.evaluate_js(
                        "document.querySelector('.wkRow summary')?.click()"
                    )
                    time.sleep(0.25)
                    self.main.evaluate_js(
                        "document.querySelector('.wkRow[open] .wkBody button.primary')?.click()"
                    )
                    for _ in range(30):
                        time.sleep(0.12)
                        report["weeklyAfter"] = self.main.evaluate_js(
                            "Array.from(document.querySelectorAll('.wkMetrics strong')).map(b=>b.innerText)"
                        )
                        if report["weeklyAfter"] != report["weekly"]:
                            break
                    for _ in range(60):
                        report["synced"] = [
                            w.evaluate_js("document.body.dataset.weeklyCount")
                            for w in [self.main, self.mini]
                        ]
                        if (
                            report["weeklyAfter"]
                            and report["synced"] == [report["weeklyAfter"][0]] * 2
                        ):
                            break
                        time.sleep(0.12)
                self.main.evaluate_js(
                    "document.querySelector('.dsTabs button:last-child')?.click()"
                )
                time.sleep(0.3)
                report["modelPreset"] = self.main.evaluate_js(
                    "Array.from(document.querySelectorAll('.dsConfig select')).map(x=>x.value).join('/')"
                )
                report["modelLinks"] = self.main.evaluate_js(
                    "document.querySelectorAll('.dsProviderNote button[type=button]').length"
                )
                self.main.evaluate_js(
                    "document.querySelector('.dsTabs button:nth-child(2)')?.click()"
                )
                for _ in range(35):
                    time.sleep(0.12)
                    report["guidePicker"] = self.main.evaluate_js(
                        "document.querySelectorAll('.dsGrid input').length"
                    )
                    if report["guidePicker"]:
                        break
                if "--guide-preview" in sys.argv and report["guidePicker"]:
                    self.send(self.main, "open", "path-labyrinth")
                    time.sleep(0.35)
                    self.main.evaluate_js(
                        "document.querySelector('.path-lookup .btn')?.click()"
                    )
                    for _ in range(30):
                        time.sleep(0.12)
                        report["scoped"] = self.main.evaluate_js(
                            "document.querySelector('.path-scope select')?.value||''"
                        )
                        if report["scoped"] == "path-labyrinth":
                            break
                    self.main.evaluate_js(
                        "document.querySelector('.dsPlan button.primary').click()"
                    )
                    for _ in range(240):
                        time.sleep(0.25)
                        report["guideRows"] = self.main.evaluate_js(
                            "document.querySelectorAll('.dsWork').length"
                        )
                        if report["guideRows"]:
                            break
                    report["manualEntry"] = self.main.evaluate_js(
                        "!!Array.from(document.querySelectorAll('.dsWork .path-links button')).find(b=>b.textContent.includes('收录'))"
                    )
                self.main.evaluate_js(
                    "Array.from(document.querySelectorAll('nav button')).find(b=>b.innerText.includes('我的守护者'))?.click()"
                )
                for _ in range(30):
                    time.sleep(0.12)
                    report["redirect"] = self.main.evaluate_js(
                        "document.querySelector('.callback code')?.textContent || ''"
                    )
                    if report["redirect"]:
                        break
                if "--online" in sys.argv:
                    self.main.evaluate_js(
                        "Array.from(document.querySelectorAll('nav button')).find(b=>b.innerText.includes('世界动态')).click()"
                    )
                    for _ in range(140):
                        time.sleep(0.25)
                        report["season"] = self.main.evaluate_js(
                            "document.querySelector('.wg-number')?.innerText || ''"
                        )
                        report["manifest"] = self.main.evaluate_js(
                            "document.querySelector('.wg-sheet dd')?.innerText || ''"
                        )
                        if report["season"] and report["manifest"]:
                            break
                    self.main.evaluate_js(
                        "Array.from(document.querySelectorAll('nav button')).find(b=>b.innerText.includes('接口中心')).click()"
                    )
                    for _ in range(40):
                        time.sleep(0.10)
                        if self.main.evaluate_js(
                            "!!document.querySelector('.query-card .primary')"
                        ):
                            break
                    # The world page just issued the same public GET. Allow its
                    # throttle window to expire and retry one explicit read error.
                    report["query"] = ""
                    report["queryErrors"] = []
                    for attempt in range(2):
                        time.sleep(1 if not attempt else 3)
                        if not self.main.evaluate_js("""(() => {
                                const form = document.querySelector('.query-card')
                                const btn = form?.querySelector('.primary:enabled')
                                if (!btn || !form.querySelector('code')?.textContent.includes('/Destiny2/Manifest/')) return false
                                btn.click()
                                return true
                            })()"""):
                            break
                        for _ in range(145):
                            time.sleep(0.2)
                            result = self.main.evaluate_js("""(() => {
                                    const pre = document.querySelector('.query-card pre')
                                    return {version:pre ? JSON.parse(pre.innerText).version : '',
                                            error:document.querySelector('.query-card [role=alert]')?.innerText || ''}
                                })()""")
                            if result["version"]:
                                report["query"] = result["version"]
                                break
                            if result["error"]:
                                report["queryErrors"].append(result["error"][:130])
                                break
                        if report["query"] or len(report["queryErrors"]) <= attempt:
                            break
                    self.mini.evaluate_js(
                        "document.querySelector('.source-article button')?.click()"
                    )
                    time.sleep(0.6)
                    report["article"] = self.mini.evaluate_js(
                        "document.querySelector('iframe')?.src || ''"
                    )
                    self.command("open", "bv-BV1aP411u7bP")
                    time.sleep(0.5)
                    self.mini.evaluate_js(
                        "document.querySelector('.movie .btn')?.click()"
                    )
                    time.sleep(0.6)
                    report["video"] = self.mini.evaluate_js(
                        "document.querySelector('iframe')?.src || ''"
                    )
                    self.command("hide")
                self.main.evaluate_js(
                    "Array.from(document.querySelectorAll('nav button')).find(b=>b.innerText.includes('服务中心')).click()"
                )
                for _ in range(40):
                    time.sleep(0.12)
                    report["services"] = self.main.evaluate_js(
                        "document.querySelectorAll('.svc-metrics article').length"
                    )
                    if report["services"] == 4:
                        break
                self.main.evaluate_js(
                    "document.querySelectorAll('.svc-tabs button')[2]?.click()"
                )
                time.sleep(0.25)
                self.main.evaluate_js(
                    "document.querySelector('.svc .primary')?.click()"
                )
                for _ in range(20):
                    time.sleep(0.12)
                    report["backups"] = self.main.evaluate_js(
                        "document.querySelectorAll('.svc select option').length"
                    )
                    if report["backups"]:
                        break
                self.main.evaluate_js(
                    "document.querySelectorAll('.svc-tabs button')[5]?.click()"
                )
                time.sleep(0.25)
                report["caps"] = self.main.evaluate_js(
                    "Array.from(document.querySelectorAll('.svc input')).map(b=>b.value)"
                )
                self.command("assistant")
                for _ in range(25):
                    time.sleep(0.12)
                    report["assistant"] = self.mini.evaluate_js(
                        "!!document.querySelector('.ga-field input')"
                    )
                    if report["assistant"]:
                        break
                self.command("pin", dict(key="salvations-edge", step=3))
                report["miniHidden"] = not win32gui.IsWindowVisible(
                    self.mini.native.Handle.ToInt64()
                )
                route = self.panels.panes["route"]
                tip = self.panels.panes["step"]
                for _ in range(45):
                    time.sleep(0.1)
                    if "真理" in tip.evaluate_js("document.body.innerText"):
                        break

                def flags(win):
                    hwnd = win.native.Handle.ToInt64()
                    return bool(
                        win32gui.IsWindowVisible(hwnd)
                        and win32gui.GetWindowLong(hwnd, win32con.GWL_EXSTYLE)
                        & win32con.WS_EX_TRANSPARENT
                    )

                report["panels"] = [
                    flags(route),
                    flags(tip),
                    "救赎的边缘" in route.evaluate_js("document.body.innerText"),
                    "真理" in tip.evaluate_js("document.body.innerText"),
                ]
                self.command("hudEdit")
                time.sleep(0.25)
                report["editMode"] = not flags(route) and route.evaluate_js(
                    "!!document.querySelector('.design')"
                )
                route.evaluate_js(
                    "document.querySelectorAll('.segments button')[1]?.click()"
                )
                time.sleep(0.55)
                report["panelSelect"] = route.evaluate_js(
                    "document.querySelector('.segments [aria-current]')?.innerText"
                )
                self.panels.control("scale", "step", 1)
                self.panels.control("alpha", "route", -1)
                self.command("hudEdit")
                time.sleep(0.22)
                self.command("next")
                time.sleep(0.4)
                report["panelNext"] = route.evaluate_js(
                    "document.querySelector('.segments [aria-current]')?.innerText"
                )
                saved = self.store.settings(self.owner).get("hudLayout", {})
                report["layout"] = [
                    saved.get("step", {}).get("scale"),
                    saved.get("route", {}).get("alpha"),
                    flags(route),
                ]
                self.command("hudEdit")
                time.sleep(0.25)
                tip.evaluate_js(
                    "document.querySelector('[title=打开当前攻略]')?.click()"
                )
                for _ in range(40):
                    time.sleep(0.1)
                    report["panelRead"] = self.mini.evaluate_js(
                        "document.querySelector('.path-objective .path-kicker')?.innerText"
                    )
                    if report["panelRead"] == "遭遇战 03":
                        break
                self.command("hide")
                report["panelHidden"] = not win32gui.IsWindowVisible(
                    route.native.Handle.ToInt64()
                )
                # A bundled, non-account image exercises the local attachment transport.
                import base64

                from local_ocr import status, recognize

                caps = status()
                report["ocrLanguages"] = caps["languages"]
                if caps["available"]:
                    fixture = (
                        (BASE.parent if getattr(sys, "frozen", False) else BASE)
                        / "docs"
                        / "agenda.png"
                    )
                    lang = caps["languages"][0]
                    sample = recognize(
                        base64.b64encode(fixture.read_bytes()).decode("ascii"), lang
                    )
                    report["ocrRead"] = bool(
                        sample.get("ok")
                        and any(
                            w in sample["text"].replace(" ", "").upper()
                            for w in ("星轨", "探索首页", "ORBIT", "今日计划")
                        )
                    )
                else:
                    report["ocrRead"] = False
                example = "data:image/jpeg;base64," + base64.b64encode(
                    (BASE / "dist/art/story.jpg").read_bytes()
                ).decode("ascii")
                key = "salvations-edge"
                self.panels.configure(
                    dict(op="duty", route=key, owner=self.owner, value="分工测试")
                )
                self.panels.configure(dict(op="preset", preset="compact"))
                self.panels.configure(dict(op="binding", route=key, preset="raid"))
                self.panels.configure(
                    dict(op="diagram", route=key, owner=self.owner, image=example)
                )
                self.command("pin", dict(key=key, step=2))
                diagram = self.panels.panes["diagram"]
                for _ in range(40):
                    time.sleep(0.1)
                    if diagram.evaluate_js(
                        "!!document.querySelector('.mechanicsMap')?.naturalWidth"
                    ):
                        break
                report["diagram"] = [
                    self.panels.preset,
                    flags(diagram),
                    diagram.evaluate_js(
                        "!!document.querySelector('.mechanicsMap')?.naturalWidth"
                    ),
                ]
                tactic = self.panels.panes["tactic"]
                for _ in range(32):
                    report["tactic"] = flags(tactic) and tactic.evaluate_js(
                        "document.querySelector('.roleText')?.textContent === '分工测试'"
                    )
                    if report["tactic"]:
                        break
                    time.sleep(0.1)
                self.panels.configure(
                    dict(op="duty", route=key, owner=self.owner, value="")
                )
                self.panels.configure(
                    dict(op="removeDiagram", route=key, owner=self.owner)
                )
                self.panels.configure(dict(op="binding", route=key, preset=""))
                report["compact"] = [
                    self.panels.preset,
                    flags(tip),
                    not flags(route),
                    not flags(diagram),
                ]
                self.command("widgets")
                if "--test-overlays" in sys.argv:
                    now = time.perf_counter
                    costs = []
                    for loop in range(12):
                        start_tick = now()
                        self.command("widgets")
                        time.sleep(0.04)
                        if not flags(tip):
                            raise AssertionError("Unable to activate HUD")
                        self.command("hudEdit")
                        self.command("hudEdit")
                        self.command("widgets")
                        if win32gui.IsWindowVisible(tip.native.Handle.ToInt64()):
                            raise AssertionError("Unable to hide HUD")
                        costs.append(round((now() - start_tick) * 1000))
                    report["hudCycles"] = [len(costs), max(costs)]
                if "--test-ocr" in sys.argv and caps["available"]:
                    # A local public app screenshot only. Never capture the desktop.
                    check = self.main.evaluate_js

                    def wait_for(expression):
                        for _ in range(110):
                            if check(expression):
                                return True
                            time.sleep(0.08)
                        return False

                    check(
                        "window.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,shiftKey:true,code:'KeyO',key:'O',bubbles:true}))"
                    )
                    assert wait_for("!!document.querySelector('.lensEmpty .primary')")
                    check("document.querySelector('.lensEmpty .primary').click()")
                    assert wait_for("!!document.querySelector('.lensEmpty.selectable')")
                    encoded = base64.b64encode(fixture.read_bytes()).decode("ascii")
                    check(
                        """(() => {
                            const f = document.querySelector('.lensMedia input[type=file]')
                            const d = new DataTransfer()
                            const bytes=Uint8Array.from(atob('"""
                        + encoded
                        + """'), b=>b.charCodeAt(0))
                            d.items.add(new File([bytes], 'agenda.png', {type:'image/png'}))
                            f.files = d.files
                            f.dispatchEvent(new Event('change',{bubbles:true}))
                            return true
                        })()"""
                    )
                    assert wait_for(
                        "!!document.querySelector('.lensMedia .primary:enabled')"
                    )
                    check("document.querySelector('.lensMedia .primary').click()")
                    report["ocrUi"] = wait_for(
                        "document.querySelector('#lensText')?.value?.length>3"
                    )
                    check(
                        "document.querySelector('.lensMedia .lensLine .link').click()"
                    )
                    report["ocrClear"] = wait_for(
                        "document.querySelector('#lensText')?.value===''&&!document.querySelector('.lensStage')"
                    )
                    for _ in range(60):
                        if self.data.get("localVision") is False:
                            break
                        time.sleep(0.05)
                    report["ocrDisabled"] = (
                        self.data.get("localVision") is False
                        and self.store.settings(self.owner).get("localVision") is False
                    )
                self.services.tray.start()
                report["tray"] = self.services.tray.active
                self.services.tray.close()
            except Exception:
                report["exception"] = traceback.format_exc()
            finally:
                write(ROOT / "report.json", report)
                self.main.destroy()
            return
        self.account.start()
        if not SMOKE:
            self.services.start()
            threading.Thread(
                target=self.guide_health.run_loop, args=(self.stop,), daemon=True
            ).start()
            threading.Thread(
                target=self.wishlist.run_loop, args=(self.stop,), daemon=True
            ).start()
            threading.Thread(
                target=self.weekly.run_loop, args=(self.stop,), daemon=True
            ).start()


class Bridge:
    def __init__(self, desk, mini):
        self._desk = desk
        self._mini = mini

    def rpc(self, action, detail=None):
        d = self._desk
        w = d.mini if self._mini else d.main
        if action == "boot":
            with d.lock:
                return dict(
                    data=d.data, owner=d.owner, mini=self._mini, keyError=d.keys.error
                )
        if action == "panels" and isinstance(detail, dict):
            op = detail.get("op")
            if (
                self._mini
                and op == "content"
                and isinstance(detail.get("content"), dict)
            ):
                d.panels.update(detail)
                return ""
            if not self._mini and op in (
                "profiles",
                "binding",
                "preset",
                "diagram",
                "removeDiagram",
                "checkDiagram",
                "duty",
                "arrange",
                "component",
            ):
                return d.panels.configure(detail)
            if op == "reset":
                return d.panels.action(op)
            if op in ("pin", "widgets", "hudEdit"):
                return d.command(op, detail.get("pin"))
            return "不支持的浮窗操作"
        if action == "local-ocr" and not self._mini and isinstance(detail, dict):
            from local_ocr import status, recognize

            if detail.get("op") == "status":
                return status()

            def allowed():
                return (
                    detail.get("op") == "read"
                    and detail.get("owner") == d.owner == d.account.owner
                    and d.data.get("localVision") is True
                )

            denied = {"ok": False, "error": "本机识别未开启，或账号已切换。"}
            with d.lock:
                if not allowed():
                    return denied
            result = recognize(detail.get("image"), detail.get("language", "auto"))
            with d.lock:
                return result if allowed() else denied
        if action == "account":
            return d.account.snapshot(self._mini)
        if action == "assistant" and isinstance(detail, dict):
            return assistant_rpc(d.guide_agent, detail)
        if action == "translate-perk" and not self._mini:
            from clarity import translate

            return translate(d.guide_agent, detail)
        if action == "clarity":
            from clarity import read_perk

            return read_perk(detail)
        if action == "index" and detail == "field.json":
            return d.field_index.read()
        if action == "field-refresh" and not self._mini:
            return d.field_index.refresh()
        if action == "index" and detail in ("atlas.json", "perk-pools.json"):
            path = d.manifest.path(detail)
            return path.read_text(encoding="utf-8") if path else ""
        if action == "guide-health" and not self._mini and isinstance(detail, dict):
            return d.guide_health.rpc(detail)
        if action == "wishlist" and not self._mini and isinstance(detail, dict):
            return d.wishlist.rpc(detail)
        if action == "services" and not self._mini and isinstance(detail, dict):
            try:
                return d.services.rpc(detail)
            except ValueError as exc:
                return {"error": str(exc)[:120]}
            except Exception as exc:
                d.store.log("服务操作", type(exc).__name__)
                return {
                    "error": "服务操作失败，已保留现有数据。请检查网络和文件访问权限。"
                }
        if action == "exit" and not self._mini:
            d.exit()
            return ""
        if (
            action == "weekly"
            and isinstance(detail, dict)
            and (not self._mini or detail.get("action") == "library")
        ):
            try:
                return d.weekly.rpc(detail)
            except GuideProblem as e:
                return {"error": str(e)}
            except Exception:
                return {"error": "无法读取或写入本机攻略库"}
        if action == "discovery" and not self._mini and isinstance(detail, dict):
            try:
                return d.guide_agent.rpc(detail)
            except GuideProblem as exc:
                return {"error": str(exc)}
            except Exception:
                return {"error": "无法读取攻略目录或保存配置，请检查本地文件"}
        if action in ("api", "world", "career", "equipment") and not self._mini:
            return d.account.consult(
                action,
                detail,
                lambda msg: d.main.create_confirmation_dialog(
                    "确认更改命运 2 游戏账号", msg + "\n\n确认发送到 Bungie？"
                ),
            )
        if action == "bungie" and not self._mini:
            error = d.account.rpc(detail["action"], detail.get("value"))
            if not error:
                d.account_changed()
            return error
        if (
            action == "hud"
            and self._mini
            and type(detail) is int
            and (detail == 0 or 250 <= detail <= 8000)
        ):
            d.set_hud(detail)
            return ""
        if action == "save":
            key = detail["key"]
            if key not in (GLOBAL | PERSONAL) - {"desktop", "hudLayout"}:
                return "不支持的数据项"
            val = detail["value"]
            if (
                key in {"autoRoute", "localSearch", "localVision"}
                and type(val) is not bool
            ):
                return "活动设置无效"
            if key == "opacity" and (type(val) is not int or not 50 <= val <= 100):
                return "不透明度超出范围"
            if key == "keys":
                err = d.keys.update(val)
                if err:
                    return err
            with d.lock:
                data = {**d.data, key: val}
                if key in PERSONAL and (
                    detail.get("owner") != d.owner or d.owner != d.account.owner
                ):
                    return "账号已切换，未保存旧账号的修改"
                d.store.save(d.owner, key, val)
                d.data = data
            if d.ready.is_set():
                if key == "opacity" and d.locked:
                    d.set_opacity(d.mini.native.Handle.ToInt64())
                d.send(d.main if self._mini else d.mini, "sync", key)
        if action == "external":
            u = urlsplit(detail)
            if (
                u.scheme == "https"
                and u.hostname
                and not u.username
                and not set('"\n\r\\') & set(detail)
            ):
                webbrowser.open(detail)
        if action == "refresh":
            d.account.rpc("refresh")
        if action in ("refresh", "market"):
            return d.account.market()
        if action in ("toggle", "hide", "open", "search", "lock"):
            d.command(action, detail)
        if action == "main":
            d.command("hide")
            d.main.restore()
            d.main.show()
            d.send(d.main, "open", detail)
        if action == "close":
            d.command("hide") if self._mini else d.main.destroy()
        if action == "min":
            w.minimize()
        if action == "max":
            if win32gui.GetWindowPlacement(w.native.Handle.ToInt64())[1] == 3:
                w.restore()
            else:
                w.maximize()
        return ""


def main():
    if ACT not in sys.argv:
        guide_sources.meter = Meter(ROOT)
    if sys.argv[1:] == ["--guide-weekly"]:
        Cycle(ROOT).run()
        return
    if ACT in sys.argv:
        if len(sys.argv) == 3 and sys.argv[1] == ACT:
            receive(ROOT, sys.argv[2])
        return
    mutex = win32event.CreateMutex(
        None, False, "Local\\OrbitGuide." + ("test" if SMOKE else "app")
    )
    already = win32api.GetLastError() == 183
    if already and "--after-update" in sys.argv:
        for _ in range(60):
            win32api.CloseHandle(mutex)
            time.sleep(0.20)
            mutex = win32event.CreateMutex(None, False, "Local\\OrbitGuide.app")
            already = win32api.GetLastError() == 183
            if not already:
                break
    if already:
        h = win32gui.FindWindow(None, "星轨 · Orbit")
        if h:
            win32gui.ShowWindow(h, win32con.SW_RESTORE)
            try:
                win32gui.SetForegroundWindow(h)
            except Exception:
                pass
        return
    d = Desk()
    url = str(BASE / "dist/index.html")
    opts = dict(frameless=True, easy_drag=False, background_color="#0c0e16")
    sw, sh = win32api.GetSystemMetrics(0), win32api.GetSystemMetrics(1)
    d.main = webview.create_window(
        "星轨 · Orbit",
        url,
        js_api=Bridge(d, False),
        width=min(sw - 45, 1410),
        height=min(sh - 75, 928),
        min_size=(930, 600),
        hidden=SMOKE or "--tray" in sys.argv,
        **opts
    )
    d.mini = webview.create_window(
        "星轨 · 速查",
        url,
        js_api=Bridge(d, True),
        width=416,
        height=min(sh - 90, 630),
        x=max(0, sw - 458),
        y=48,
        min_size=(335, 300),
        hidden=True,
        on_top=True,
        **opts
    )
    d.panels.attach(str(BASE / "dist/hud.html"))
    d.main.events.closing += d.close
    d.mini.events.closing += d.close_mini
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    webview.settings["DRAG_REGION_DIRECT_TARGET_ONLY"] = True
    webview.start(d.start, gui="edgechromium", private_mode=True)


if __name__ == "__main__":
    main()
