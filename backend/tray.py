"""Shell notifications, opt-in login launch and game-window detection."""

import ctypes, re, sys, threading, winreg
from pathlib import Path
import win32api, win32con as c, win32gui as gui

RUN = r"Software\Microsoft\Windows\CurrentVersion\Run"
NAME = "OrbitGuide"


def startup(enable=None):
    target = '"' + str(Path(sys.executable).resolve()) + '" --tray'
    if enable is None:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN) as key:
                return winreg.QueryValueEx(key, NAME)[0] == target
        except FileNotFoundError:
            return False
    if not getattr(sys, "frozen", False):
        raise ValueError("请在正式版中开启登录启动")
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN) as key:
        if enable:
            winreg.SetValueEx(key, NAME, 0, winreg.REG_SZ, target)
        else:
            try:
                winreg.DeleteValue(key, NAME)
            except FileNotFoundError:
                pass


def game_open():
    found = []

    def test(hwnd, _):
        if gui.IsWindowVisible(hwnd) and re.fullmatch(
            r"(?:Destiny\s*2|命运\s*2|命運\s*2)(?:\s*[:：]\s*[^-]{1,50})?",
            gui.GetWindowText(hwnd).strip(),
            re.I,
        ):
            found.append(hwnd)

    gui.EnumWindows(test, None)
    return bool(found)


def online():
    flags = ctypes.c_ulong()
    return bool(ctypes.windll.wininet.InternetGetConnectedState(ctypes.byref(flags), 0))


class Tray:
    def __init__(self, desk):
        self.desk = desk
        self.event = c.WM_USER + 41
        self.ready = threading.Event()
        self.hwnd = None
        self.active = False
        self.icon = None
        self.rebuild = gui.RegisterWindowMessage("TaskbarCreated")

    def start(self):
        threading.Thread(target=self.loop, daemon=True, name="Orbit tray").start()
        self.ready.wait(3)

    def add(self):
        gui.Shell_NotifyIcon(
            gui.NIM_ADD,
            (
                self.hwnd,
                1,
                gui.NIF_ICON | gui.NIF_MESSAGE | gui.NIF_TIP,
                self.event,
                self.icon,
                "星轨 · OrbitGuide",
            ),
        )
        self.active = True

    def notify(self, title, body):
        if not self.active:
            return
        try:
            gui.Shell_NotifyIcon(
                gui.NIM_MODIFY,
                (
                    self.hwnd,
                    1,
                    gui.NIF_INFO,
                    self.event,
                    self.icon,
                    "星轨",
                    body[:220],
                    8000,
                    title[:60],
                    gui.NIIF_INFO,
                ),
            )
        except Exception:
            pass

    def show(self):
        self.desk.main.show()
        self.desk.main.restore()

    def menu(self, hwnd):
        menu = gui.CreatePopupMenu()
        try:
            for item, label in enumerate(
                ("显示星轨", "显示或隐藏小窗", "攻略助手", "立即同步角色", "退出星轨"),
                1,
            ):
                if item == 5:
                    gui.AppendMenu(menu, c.MF_SEPARATOR, 0, None)
                gui.AppendMenu(menu, c.MF_STRING, item, label)
            x, y = gui.GetCursorPos()
            gui.SetForegroundWindow(hwnd)
            gui.TrackPopupMenu(
                menu, c.TPM_LEFTALIGN | c.TPM_RIGHTBUTTON, x, y, 0, hwnd, None
            )
            gui.PostMessage(hwnd, c.WM_NULL, 0, 0)
        finally:
            gui.DestroyMenu(menu)

    def call(self, action):
        if action == 1:
            self.show()
        if action == 2:
            self.desk.command("toggle")
        if action == 3:
            self.desk.command("assistant")
        if action == 4:
            self.desk.account.rpc("refresh")
        if action == 5:
            self.desk.exit()

    def handle(self, hwnd, msg, w, l):
        if msg == self.event:
            if l == c.WM_RBUTTONUP:
                self.menu(hwnd)
            if l in (c.WM_LBUTTONUP, getattr(gui, "NIN_BALLOONUSERCLICK", 0x405)):
                threading.Thread(target=self.show, daemon=True).start()
        elif msg == self.rebuild:
            self.add()
        elif msg == c.WM_COMMAND:
            threading.Thread(target=self.call, args=(w & 0xFFFF,), daemon=True).start()
        elif msg == c.WM_CLOSE:
            gui.DestroyWindow(hwnd)
        elif msg == c.WM_DESTROY:
            try:
                gui.Shell_NotifyIcon(gui.NIM_DELETE, (hwnd, 1))
            finally:
                self.active = False
                gui.PostQuitMessage(0)
        else:
            return gui.DefWindowProc(hwnd, msg, w, l)
        return 0

    def loop(self):
        try:
            wc = gui.WNDCLASS()
            wc.hInstance = win32api.GetModuleHandle(None)
            wc.lpszClassName = "OrbitGuide.StatusIcon"
            wc.lpfnWndProc = self.handle
            atom = gui.RegisterClass(wc)
            self.hwnd = gui.CreateWindow(
                atom, "OrbitGuide.StatusIcon", 0, 0, 0, 0, 0, 0, 0, wc.hInstance, None
            )
            self.icon = (
                gui.ExtractIconEx(sys.executable, 0)[0][0]
                if getattr(sys, "frozen", False)
                else gui.LoadIcon(0, c.IDI_APPLICATION)
            )
            self.add()
            self.ready.set()
            gui.PumpMessages()
        except Exception as ex:
            self.desk.store.log("系统托盘", "初始化失败 · " + type(ex).__name__)
        finally:
            self.active = False
            self.ready.set()

    def close(self):
        if self.hwnd and gui.IsWindow(self.hwnd):
            gui.PostMessage(self.hwnd, c.WM_CLOSE, 0, 0)
