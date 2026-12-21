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
from hotkeys import DEFAULT, Keys
from oauth_native import ACT, receive
from bungie import Account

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
        self.store = ROOT / "user.json"
        self.lock = threading.RLock()
        self.data = read(self.store, {})
        self.stop = threading.Event()
        self.ready = threading.Event()
        self.closing = False
        self.keys = Keys(self.command)
        self.data["keys"] = {**DEFAULT, **self.data.get("keys", {})}
        self.keys.error = self.keys.update(self.data["keys"])
        self.locked = False
        self.cmd_lock = threading.RLock()
        self.return_hwnd = None
        self.account = Account(ROOT, self.account_changed)
        if not SMOKE and (ROOT / "signin.bin").exists():
            self.account.auth.clear()

    def account_changed(self):
        if not self.ready.is_set() or self.closing:
            return
        for win in (self.main, self.mini):
            self.send(win, "account")

    def command(self, action, detail=None):
        if not self.ready.wait(6) or self.closing:
            return
        with self.cmd_lock:
            self._command(action, detail)

    def _command(self, action, detail):
        mini = self.mini
        hwnd = mini.native.Handle.ToInt64()
        if action in ("prev", "next"):
            if win32gui.IsWindowVisible(hwnd):
                self.send(mini, action)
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
                win32gui.SetWindowLong(hwnd, win32con.GWL_EXSTYLE, ex | flags)
                win32gui.SetLayeredWindowAttributes(hwnd, 0, 220, win32con.LWA_ALPHA)
                if self.return_hwnd and win32gui.IsWindow(self.return_hwnd):
                    try:
                        win32gui.SetForegroundWindow(self.return_hwnd)
                    except Exception:
                        pass
            else:
                win32gui.SetLayeredWindowAttributes(hwnd, 0, 255, win32con.LWA_ALPHA)
                win32gui.SetWindowLong(hwnd, win32con.GWL_EXSTYLE, self.original_ex)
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

    def close(self):
        if not self.closing:
            self.closing = True
            self.stop.set()
            self.account.close()
            self.keys.close()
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
                    self.main.evaluate_js(
                        "document.querySelector('.query-card .primary')?.click()"
                    )
                    for _ in range(110):
                        time.sleep(0.2)
                        report["query"] = self.main.evaluate_js(
                            "document.querySelector('.query-card pre') ? JSON.parse(document.querySelector('.query-card pre').innerText).version : ''"
                        )
                        if report["query"]:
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
            except Exception:
                report["exception"] = traceback.format_exc()
            finally:
                write(ROOT / "report.json", report)
                self.main.destroy()
            return
        self.account.start()


class Bridge:
    def __init__(self, desk, mini):
        self._desk = desk
        self._mini = mini

    def rpc(self, action, detail=None):
        d = self._desk
        w = d.mini if self._mini else d.main
        if action == "boot":
            with d.lock:
                return dict(data=d.data, mini=self._mini, keyError=d.keys.error)
        if action == "account":
            return d.account.snapshot(self._mini)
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
        if action == "save":
            key = detail["key"]
            if key not in (
                "tiers",
                "favs",
                "done",
                "custom",
                "recent",
                "keys",
                "reduce",
                "plans",
                "progress",
                "scale",
            ):
                return "不支持的数据项"
            val = detail["value"]
            if key == "keys":
                err = d.keys.update(val)
                if err:
                    return err
            with d.lock:
                data = {**d.data, key: val}
                write(d.store, data)
                d.data = data
            if d.ready.is_set():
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
    if ACT in sys.argv:
        if len(sys.argv) == 3 and sys.argv[1] == ACT:
            receive(ROOT, sys.argv[2])
        return
    mutex = win32event.CreateMutex(
        None, False, "Local\\OrbitGuide." + ("test" if SMOKE else "app")
    )
    if win32api.GetLastError() == 183:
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
        hidden=SMOKE,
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
        min_size=(335, 380),
        hidden=True,
        on_top=True,
        **opts
    )
    d.main.events.closing += d.close
    d.mini.events.closing += d.close_mini
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    webview.settings["DRAG_REGION_DIRECT_TARGET_ONLY"] = True
    webview.start(d.start, gui="edgechromium", private_mode=True)


if __name__ == "__main__":
    main()
