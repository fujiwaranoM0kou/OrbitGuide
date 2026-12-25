"""Own the Windows hotkeys on one message thread, swapping all bindings atomically."""

import ctypes as ct
import queue
import threading
from ctypes import wintypes
import win32api

DEFAULT = dict(
    widgets="Alt+H",
    hudEdit="Ctrl+Alt+H",
    assistant="Alt+J",
    toggle="Alt+G",
    search="Alt+Q",
    lock="Alt+L",
    prev="Alt+PageUp",
    next="Alt+PageDown",
)
MOD = dict(Alt=1, Ctrl=2, Shift=4)
VK = dict(PageUp=33, PageDown=34, Home=36, End=35, Left=37, Up=38, Right=39, Down=40)
VK.update({chr(k): k for k in [*range(48, 58), *range(65, 91)]})
VK.update({f"F{k}": 111 + k for k in range(1, 12)})


def parse(combo):
    *mods, key = combo.split("+")
    if (
        not mods
        or len(mods) != len(set(mods))
        or key not in VK
        or not set(mods) <= MOD.keys()
    ):
        raise ValueError("请用 Ctrl 或 Alt 搭配字母、数字、方向键、翻页键或 F1–F11")
    if not ({"Alt", "Ctrl"} & set(mods)) or combo in (
        "Alt+F4",
        "Ctrl+K",
        "Ctrl+C",
        "Ctrl+V",
        "Ctrl+X",
        "Ctrl+A",
        "Ctrl+Z",
        "Ctrl+S",
        "Ctrl+F",
        "Ctrl+W",
    ):
        raise ValueError("请避开常用的系统快捷键，组合中需要 Alt 或 Ctrl")
    return sum(MOD[m] for m in mods) | 0x4000, VK[key]


class Keys:
    def __init__(self, callback):
        self.queue = queue.Queue()
        self.callback = callback
        self.started = threading.Event()
        self.bound = {}
        self.error = ""
        threading.Thread(target=self.loop, daemon=True).start()
        self.started.wait(3)

    def _register(self, keys):
        for idx, (action, name) in enumerate(keys.items(), 11):
            if ct.windll.user32.RegisterHotKey(None, idx, *parse(name)):
                self.bound[idx] = (action, name)
            else:
                return f"{name} 被占用，换一个组合再试"
        return ""

    def _clear(self):
        for idx in self.bound:
            ct.windll.user32.UnregisterHotKey(None, idx)
        self.bound.clear()

    def update(self, keys):
        if set(keys) != set(DEFAULT):
            return "快捷键数量不匹配"
        try:
            if len({parse(name) for name in keys.values()}) != len(keys):
                return "快捷键不能重复"
        except (ValueError, AttributeError) as e:
            return str(e)
        done = threading.Event()
        result = []
        self.queue.put((keys, done, result))
        ct.windll.user32.PostThreadMessageW(self.tid, 0x8001, 0, 0)
        return result[0] if done.wait(3) else "快捷键服务暂时无响应"

    def loop(self):
        msg = wintypes.MSG()
        user = ct.windll.user32
        self.tid = win32api.GetCurrentThreadId()
        user.PeekMessageW(ct.byref(msg), None, 0, 0, 0)
        self.started.set()
        while user.GetMessageW(ct.byref(msg), None, 0, 0) > 0:
            if msg.message == 0x8001:
                keys, done, result = self.queue.get()
                old = dict(self.bound.values())
                self._clear()
                err = self._register(keys)
                if err:
                    self._clear()
                    if old:
                        self.error = self._register(old)
                    else:
                        self.error = err
                else:
                    self.error = ""
                result.append(err)
                done.set()
            if msg.message == 0x0312 and msg.wParam in self.bound:
                threading.Thread(
                    target=self.callback, args=(self.bound[msg.wParam][0],), daemon=True
                ).start()
        self._clear()

    def close(self):
        ct.windll.user32.PostThreadMessageW(self.tid, 0x12, 0, 0)
