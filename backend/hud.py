"""Independent local WebView2 panels. All native operations target Orbit's own windows."""

import ctypes
import threading
import webbrowser
from urllib.parse import urlsplit
import webview
import win32api
import win32gui as gui
import win32con as c

if __package__:
    from .hud_profiles import (
        Profiles,
        Diagrams,
        defaults,
        PRESETS,
        valid,
        DOCKS,
        duties,
        placements,
    )
else:
    from hud_profiles import (
        Profiles,
        Diagrams,
        defaults,
        PRESETS,
        valid,
        DOCKS,
        duties,
        placements,
    )

# STYLECHANGING is sent synchronously to the Forms thread. WinDLL releases the
# interpreter lock while the WebView2 message handler on that thread runs.
_set_style = ctypes.WinDLL("user32", use_last_error=True).SetWindowLongW
_set_style.argtypes = (ctypes.c_void_p, ctypes.c_int, ctypes.c_long)
_set_style.restype = ctypes.c_long


def set_extended_style(hwnd, style):
    if gui.GetWindowLong(hwnd, c.GWL_EXSTYLE) == style:
        return
    ctypes.set_last_error(0)
    if not _set_style(hwnd, c.GWL_EXSTYLE, style) and ctypes.get_last_error():
        raise ctypes.WinError(ctypes.get_last_error())


SIZE = {
    "step": (366, 172),
    "route": (366, 117),
    "diagram": (366, 284),
    "tactic": (366, 142),
}
FLAGS = c.WS_EX_NOACTIVATE | c.WS_EX_TRANSPARENT


def article_url(content, arg):
    """Open only a link the user clicked in the current, visible card."""
    if not isinstance(arg, dict) or arg.get("point") != (
        content.get("point") or content.get("key")
    ):
        return None
    address = arg.get("url")
    links = content.get("links", [])
    if not isinstance(links, list) or not any(
        isinstance(item, dict) and item.get("url") == address for item in links
    ):
        return None
    if (
        not isinstance(address, str)
        or len(address) > 2048
        or any(ch.isspace() or ord(ch) < 32 or ch in '"\\' for ch in address)
    ):
        return None
    try:
        url = urlsplit(address)
        if (
            url.scheme == "https"
            and url.hostname
            and url.username is None
            and url.password is None
            and url.port in (None, 443)
        ):
            return address
    except ValueError:
        pass
    return None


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
            enabled=src.get("enabled", k in ("step", "route")) is True,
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
        self.duties = duties(self.d.data.get("hudDuties"))
        self.last_bounds = {}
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

    def _assignment(self):
        for name in ("point", "key"):
            k = self.content.get(name)
            if valid(k) and k in self.duties:
                return self.duties[k]
        return ""

    def configure(self, detail):
        with self.lock:
            op = detail.get("op")
            key = detail.get("route")
            preset = detail.get("preset")
            if "owner" in detail and detail["owner"] != self.d.owner:
                return dict(error="账号已切换")
            if self.edit and op not in ("profiles", "checkDiagram"):
                self._save()
            if op == "duty" and valid(key) and detail.get("owner") == self.d.owner:
                value = detail.get("value")
                if not isinstance(value, str) or len(value) > 60:
                    return dict(error="分工最多 60 字")
                value = " ".join(value.split())
                revised = self.duties.copy()
                if value:
                    revised[key] = value
                    self.profiles.boxes[self.profiles.choose(key.split("/")[0])][
                        "tactic"
                    ]["enabled"] = True
                else:
                    revised.pop(key, None)
                self.d.store.save(self.d.owner, "hudDuties", revised)
                self.d.data["hudDuties"] = self.duties = revised
            elif op == "arrange" and preset in PRESETS and detail.get("dock") in DOCKS:
                self.profiles.docks[preset] = detail["dock"]
                for box in self.profiles.boxes[preset].values():
                    box["x"] = box["y"] = None
            elif (
                op == "component"
                and preset in PRESETS
                and detail.get("kind") in SIZE
                and type(detail.get("enabled")) is bool
            ):
                kind = detail["kind"]
                boxes = self.profiles.boxes[preset]
                if (
                    kind in ("route", "step")
                    and not detail["enabled"]
                    and not boxes["route" if kind == "step" else "step"]["enabled"]
                ):
                    return dict(error="请保留步骤或关卡进度中的一个")
                boxes[kind]["enabled"] = detail["enabled"]
            elif op == "binding" and valid(key) and (preset in PRESETS or preset == ""):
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
                self._select()
                self._persist()
                if self.visible:
                    for k in SIZE:
                        self._position(k)
            return dict(
                main=self.profiles.main,
                current=self.preset,
                bindings=self.profiles.routes.copy(),
                duties=self.duties.copy(),
                docks=self.profiles.docks.copy(),
                components={
                    name: {k: b["enabled"] for k, b in settings.items()}
                    for name, settings in self.profiles.boxes.items()
                },
                custom={
                    name: any(
                        b["x"] is not None and b["y"] is not None
                        for b in settings.values()
                    )
                    for name, settings in self.profiles.boxes.items()
                },
            )

    def attach(self, url):
        for name, (w, h) in SIZE.items():
            win = webview.create_window(
                "星轨 · "
                + {
                    "step": "步骤提示",
                    "route": "关卡进度",
                    "diagram": "机制图",
                    "tactic": "分工与原作",
                }[name],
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
            duty=self._assignment(),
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
            self._remember(k, h)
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
        x, y, w, height = placements(
            (left, top, right, bottom),
            factor,
            SIZE,
            self.boxes,
            self.profiles.docks[self.preset],
            self.edit,
        )[k]
        style = (
            gui.GetWindowLong(h, c.GWL_EXSTYLE) | c.WS_EX_LAYERED | c.WS_EX_TOOLWINDOW
        )
        style = (style & ~FLAGS) if self.edit else (style | FLAGS)
        set_extended_style(h, style)
        gui.SetLayeredWindowAttributes(
            h, 0, 255 if self.edit else round(255 * b["alpha"] / 100), c.LWA_ALPHA
        )
        if not self.edit and (
            not b["enabled"]
            or (k == "diagram" and not self.picture)
            or (
                k == "tactic"
                and not self._assignment()
                and not self.content.get("links")
            )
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

        self.last_bounds[k] = gui.GetWindowRect(h)[:2]

    def _remember(self, k, h):
        current = gui.GetWindowRect(h)[:2]
        if current != self.last_bounds.get(k):
            self.boxes[k]["x"], self.boxes[k]["y"] = current

    def _save(self):
        for k, win in self.panes.items():
            h = win.native.Handle.ToInt64()
            if gui.IsWindowVisible(h):
                self._remember(k, h)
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
                self.profiles.docks[self.preset] = "right"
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
            self.d.send(
                self.d.mini,
                "hudControl",
                dict(op=op, context=self.content.get("context")),
            )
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
                    switched
                    or (
                        not self.edit
                        and (k == "tactic" or (image_changed and k == "diagram"))
                    )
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
        if action == "source":
            with self.lock:
                if not self.visible or not self.edit:
                    return False
                url = article_url(self.content, arg)
            if not url:
                return False
            try:
                return webbrowser.open(url)
            except (OSError, webbrowser.Error):
                return False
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
                    k in ("route", "step")
                    and b["enabled"]
                    and sum(self.boxes[n]["enabled"] for n in ("step", "route")) == 1
                ):
                    return
                b["enabled"] = not b["enabled"]
                self._notify(k)
            elif action == "align":
                b["x"] = b["y"] = None
                self._position(k)
            elif action in ("scale", "alpha") and type(arg) == int:
                b[action] += 5 if arg > 0 else -5
                self.boxes = layout(self.boxes)
                self.profiles.boxes[self.preset] = self.boxes
                self._position(k, True)
            elif (
                action == "mark"
                and isinstance(arg, dict)
                and self.content.get("canMark")
                and arg.get("point") == self.content.get("point")
            ):
                self.d.send(
                    self.d.mini,
                    "hudControl",
                    dict(
                        op="mark",
                        context=self.content.get("context"),
                        index=self.content.get("index"),
                        point=self.content.get("point"),
                    ),
                )
            elif action in ("next", "prev", "step", "follow", "undo", "hold"):
                self.d.send(
                    self.d.mini,
                    "hudControl",
                    dict(op=action, index=arg, context=self.content.get("context")),
                )
            return self._snapshot(k)
