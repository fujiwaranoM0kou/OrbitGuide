"""Two local WebView2 panels. All native operations target Orbit's own windows."""

import ctypes
import threading
import webview
import win32api
import win32gui as gui
import win32con as c

if __package__:
    from .hud_profiles import Profiles, Diagrams, defaults, PRESETS, valid
else:
    from hud_profiles import Profiles, Diagrams, defaults, PRESETS, valid

SIZE = {"step": (366, 172), "route": (366, 117), "diagram": (366, 284)}
FLAGS = c.WS_EX_NOACTIVATE | c.WS_EX_TRANSPARENT


def layout(raw):
    out = {}
    for k in SIZE:
        src = raw.get(k, {}) if isinstance(raw, dict) else {}
        if not isinstance(src, dict):
            src = {}

        def number(key, default, lo, hi):
            x = src.get(key)
            return max(lo, min(hi, x)) if type(x) == int else default

        out[k] = dict(
            x=number("x", None, -100000, 100000),
            y=number("y", None, -100000, 100000),
            scale=number("scale", 100, 75, 145),
            alpha=number("alpha", 90, 40, 100),
            enabled=src.get("enabled", k != "diagram") is True,
        )
    if not any(out[k]["enabled"] for k in ("step", "route")):
        out["step"]["enabled"] = True
    return out


class HudApi:
    def __init__(self, layer, name):
        self._layer = layer
        self._name = name

    def rpc(self, action, arg=None):
        if action == "read":
            self._layer.read()
            return
        return self._layer.control(action, self._name, arg)


class HudLayer:
    def __init__(self, desk):
        self.d = desk
        self.panes = {}
        self.images = Diagrams(desk.store.root)
        self.reload(desk.data.get("hudLayout"))
        self.edit = False
        self.visible = False
        self.content = {}
        self.lock = threading.RLock()

    def reload(self, raw):
        self.profiles = Profiles(raw, layout)
        self.preset = self.profiles.main
        self.boxes = self.profiles.boxes[self.preset]
        self.picture = None
        self.image_id = ""
        self.version = 0

    def _persist(self):
        self.profiles.boxes[self.preset] = self.boxes
        value = self.profiles.data()
        self.d.store.save(self.d.owner, "hudLayout", value)
        self.d.data["hudLayout"] = value

    def _select(self):
        target = self.profiles.choose(self.content.get("key"))
        if target == self.preset:
            return False
        if self.edit:
            self._save()
        self.preset = target
        self.boxes = self.profiles.boxes[target]
        return True

    def _picture(self, force=False):
        keys = [
            v for v in (self.content.get("point"), self.content.get("key")) if valid(v)
        ]
        key = "|".join(keys)
        if key == self.image_id and not force:
            return False
        self.image_id = key
        self.picture = None
        for k in keys:
            self.picture = self.images.read(self.d.owner, k)
            if self.picture:
                break
        self.version += 1
        return True

    def configure(self, detail):
        with self.lock:
            op = detail.get("op")
            key = detail.get("route")
            preset = detail.get("preset")
            if op == "binding" and valid(key) and (preset in PRESETS or preset == ""):
                if preset:
                    self.profiles.routes[key] = preset
                else:
                    self.profiles.routes.pop(key, None)
            elif op == "preset" and preset in PRESETS:
                self.profiles.main = preset
            elif op in ("diagram", "removeDiagram", "checkDiagram") and valid(key):
                if detail.get("owner") != self.d.owner:
                    return dict(error="账号已切换")
                if op == "checkDiagram":
                    return dict(attached=bool(self.images.read(self.d.owner, key)))
                try:
                    if op == "diagram" and not detail.get("image"):
                        raise ValueError
                    self.images.update(
                        self.d.owner,
                        key,
                        detail.get("image") if op == "diagram" else None,
                    )
                except (ValueError, OSError):
                    return dict(
                        error="无法保存图片，请使用 5 MB 以内的 PNG、JPEG 或 WebP。"
                    )
                if op == "diagram":
                    self.profiles.boxes[self.profiles.choose(key.split("/")[0])][
                        "diagram"
                    ]["enabled"] = True
                self._picture(True)
            elif op != "profiles":
                return dict(error="无效布局")
            if op != "profiles":
                if self.edit:
                    self._save()
                self._select()
                self._persist()
                if self.visible:
                    for k in SIZE:
                        self._position(k)
            return dict(
                main=self.profiles.main,
                current=self.preset,
                bindings=self.profiles.routes.copy(),
            )

    def attach(self, url):
        for name, (w, h) in SIZE.items():
            win = webview.create_window(
                "星轨 · "
                + {"step": "步骤提示", "route": "关卡进度", "diagram": "机制图"}[name],
                url,
                js_api=HudApi(self, name),
                width=w,
                height=h,
                min_size=(180, 60),
                frameless=True,
                hidden=True,
                resizable=False,
                easy_drag=False,
                on_top=True,
                background_color="#101522",
            )
            win.events.closing += self._closing
            self.panes[name] = win

    def _closing(self):
        if not self.d.closing:
            threading.Thread(target=self.hide, daemon=True).start()
            return False

    def close(self):
        if self.edit:
            self._save()
        for win in self.panes.values():
            win.destroy()

    def _snapshot(self, k):
        return dict(
            kind=k,
            box=self.boxes[k].copy(),
            editing=self.edit,
            keys=self.d.data["keys"],
            content=self.content,
            diagramVersion=self.version,
            picture=bool(self.picture),
            preset=self.preset,
        )

    def _notify(self, k):
        win = self.panes[k]
        if self.visible and win.events.loaded.is_set():
            self.d.send(win, "widgets", self._snapshot(k))

    def _position(self, k, remember=False):
        win = self.panes[k]
        h = win.native.Handle.ToInt64()
        b = self.boxes[k]
        if remember and gui.IsWindowVisible(h):
            b["x"], b["y"] = gui.GetWindowRect(h)[:2]
        monitor = win32api.MonitorFromWindow(h, c.MONITOR_DEFAULTTONEAREST)
        if b["x"] is not None and b["y"] is not None:
            monitor = win32api.MonitorFromPoint(
                (b["x"] + 12, b["y"] + 12), c.MONITOR_DEFAULTTONEAREST
            )
        else:
            monitor = win32api.MonitorFromWindow(
                self.d.main.native.Handle.ToInt64(), c.MONITOR_DEFAULTTONEAREST
            )
        left, top, right, bottom = win32api.GetMonitorInfo(monitor)["Work"]
        dpi = ctypes.windll.user32.GetDpiForWindow(ctypes.c_void_p(h)) or 96
        factor = dpi / 96
        w, height = SIZE[k]
        w = round(w * factor * b["scale"] / 100)
        height = round((height * b["scale"] / 100 + (40 if self.edit else 0)) * factor)
        x = (
            b["x"]
            if b["x"] is not None
            else (left + 26 if k == "diagram" else right - w - 26)
        )
        y = (
            b["y"]
            if b["y"] is not None
            else top
            + round((60 if k == "route" else 235 if k == "step" else 180) * factor)
        )
        x = max(left, min(x, right - w))
        y = max(top, min(y, bottom - height))
        style = (
            gui.GetWindowLong(h, c.GWL_EXSTYLE) | c.WS_EX_LAYERED | c.WS_EX_TOOLWINDOW
        )
        style = (style & ~FLAGS) if self.edit else (style | FLAGS)
        gui.SetWindowLong(h, c.GWL_EXSTYLE, style)
        gui.SetLayeredWindowAttributes(
            h, 0, 255 if self.edit else round(255 * b["alpha"] / 100), c.LWA_ALPHA
        )
        if not self.edit and (
            not b["enabled"] or (k == "diagram" and not self.picture)
        ):
            gui.ShowWindow(h, c.SW_HIDE)
            return
        self._notify(k)
        gui.SetWindowPos(
            h,
            c.HWND_TOPMOST,
            x,
            y,
            w,
            height,
            c.SWP_NOACTIVATE | c.SWP_SHOWWINDOW | c.SWP_FRAMECHANGED,
        )

    def _save(self):
        for k, win in self.panes.items():
            h = win.native.Handle.ToInt64()
            if gui.IsWindowVisible(h):
                self.boxes[k]["x"], self.boxes[k]["y"] = gui.GetWindowRect(h)[:2]
        self._persist()

    def hide(self):
        with self.lock:
            if self.edit:
                self._save()
            self.visible = self.edit = False
            for win in self.panes.values():
                if win.native is not None:
                    gui.ShowWindow(win.native.Handle.ToInt64(), c.SW_HIDE)

    def activate(self, edit=False):
        with self.lock:
            if self.d.keys.error and not edit:
                if self.edit:
                    self.hide()
                return "请先解决快捷键冲突，以便关闭浮窗。"
            if not all(w.events.loaded.wait(3) for w in self.panes.values()):
                return "浮窗正在载入，请稍后重试。"
            if self.edit:
                self._save()
            self.visible = True
            self.edit = edit
            for k in SIZE:
                self._position(k)
            return ""

    def action(self, op, arg=None):
        if op == "widgets" and self.visible:
            self.hide()
            return ""
        if op == "hudEdit" and self.visible:
            return self.activate(not self.edit)
        if op == "reset":
            with self.lock:
                self.boxes = layout(defaults(self.preset))
                self._persist()
                if self.visible:
                    for k in SIZE:
                        self._position(k)
            return ""
        if op in ("widgets", "hudEdit", "pin"):
            self.d.send(
                self.d.mini,
                "hudControl",
                dict(op=op, **({"pin": arg} if op == "pin" else {})),
            )
            return self.activate(op == "hudEdit")
        if self.visible and op in ("prev", "next"):
            self.d.send(self.d.mini, "hudControl", dict(op=op))
        return ""

    def update(self, detail):
        with self.lock:
            if detail.get("owner") != self.d.owner:
                return
            self.content = detail["content"]
            switched = self._select()
            image_changed = self._picture()
            for k in SIZE:
                if self.visible and (
                    switched or (image_changed and k == "diagram" and not self.edit)
                ):
                    self._position(k)
                else:
                    self._notify(k)

    def read(self):
        with self.lock:
            key = self.content.get("key")
            if not (self.visible and self.edit and isinstance(key, str) and key):
                return
            index = self.content.get("index")
            target = "path-" + key
            if type(index) == int and index >= 0:
                target += "#jump-" + str(index)
            self.hide()
        self.d.command("open", target)

    def control(self, action, k, arg):
        with self.lock:
            if action == "image" and k == "diagram":
                return self.picture
            if action == "state":
                return self._snapshot(k)
            if action == "hide":
                self.hide()
            if not (self.visible and self.edit):
                return
            b = self.boxes[k]
            if action == "finish":
                if self.d.keys.error:
                    self.hide()
                else:
                    self.activate(False)
            elif action == "toggle":
                if (
                    k != "diagram"
                    and b["enabled"]
                    and sum(self.boxes[n]["enabled"] for n in ("step", "route")) == 1
                ):
                    return
                b["enabled"] = not b["enabled"]
                self._notify(k)
            elif action in ("scale", "alpha") and type(arg) == int:
                b[action] += 5 if arg > 0 else -5
                self.boxes = layout(self.boxes)
                self.profiles.boxes[self.preset] = self.boxes
                self._position(k, True)
            elif action in ("next", "prev", "step", "follow"):
                self.d.send(self.d.mini, "hudControl", dict(op=action, index=arg))
            return self._snapshot(k)
