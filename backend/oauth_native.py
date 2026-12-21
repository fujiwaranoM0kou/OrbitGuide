"""Single-use Bungie Public OAuth return channel for a native Windows client."""

from __future__ import annotations
import json
import os
import re
import secrets
import subprocess
import sys
import time
import winreg
import win32crypt
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

SCHEME = "orbitguide-d2"
REDIRECT = SCHEME + "://oauth/callback"
REG_PATH = r"Software\Classes" + "\\" + SCHEME
ACT = "--bungie-callback"
AUTH_URL = "https://www.bungie.net/en/oauth/authorize"
TOKEN_URL = "https://www.bungie.net/platform/app/oauth/token/"


class Problem(Exception):
    """Only display these fixed messages in the UI. Never expose raw request errors."""


class Reauthorize(Problem):
    pass


def protected_write(path: Path, value: dict):
    payload = json.dumps(value, ensure_ascii=False).encode("utf8")
    encrypted = win32crypt.CryptProtectData(payload, "OrbitGuide", None, None, None, 1)
    buffer = path.with_suffix(".tmp")
    buffer.write_bytes(encrypted)
    os.replace(buffer, path)


def protected_read(path: Path):
    if not path.is_file():
        return {}
    try:
        value = json.loads(
            win32crypt.CryptUnprotectData(path.read_bytes(), None, None, None, 1)[1]
        )
        if isinstance(value, dict):
            return value
    except Exception:
        pass
    raise Problem("无法读取本机的授权配置。请清除连接后重新配置。")


def check_app(client_id, api_key):
    if not isinstance(client_id, str) or not re.fullmatch(
        r"[1-9]\d{0,15}", client_id, re.ASCII
    ):
        raise Problem("Client ID 需要填写开发者门户的数字编号。")
    if not isinstance(api_key, str) or not re.fullmatch(
        r"[A-Za-z0-9_.+/=-]{12,180}", api_key
    ):
        raise Problem("API Key 格式不正确，请在 Bungie 应用页面核对。")
    return {"client": client_id, "key": api_key}


def parse_callback(url, expected):
    if (
        not isinstance(url, str)
        or len(url) > 4096
        or not expected
        or any(c in url for c in ("\n", "\r", "\t", "\\", '"'))
    ):
        return None
    try:
        u = urlsplit(url)
        if (u.scheme, u.netloc, u.path, u.fragment) != (
            SCHEME,
            "oauth",
            "/callback",
            "",
        ):
            return None
        q = parse_qs(
            u.query, keep_blank_values=True, strict_parsing=True, max_num_fields=12
        )
        state = q.get("state", [])
        if len(state) != 1 or not secrets.compare_digest(
            state[0].encode(), expected.encode()
        ):
            return None
        if "error" in q:
            return {"state": expected, "denied": True}
        codes = q.get("code", [])
        if (
            len(codes) != 1
            or not 0 < len(codes[0]) <= 2048
            or not codes[0].isprintable()
        ):
            return None
        return {"state": expected, "code": codes[0]}
    except (TypeError, ValueError):
        return None


def receive(root: Path, url: str):
    """Invoked by the OS in the short-lived second process, before the app mutex."""
    try:
        req = protected_read(root / "signin.bin")
        if req.get("expires", 0) <= time.time():
            return False
        reply = parse_callback(url, req.get("state"))
        if not reply:
            return False
        protected_write(root / "callback.bin", reply)
        return True
    except Exception:
        return False


def executable():
    if getattr(sys, "frozen", False):
        return [sys.executable]
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    return [
        str(pythonw if pythonw.is_file() else sys.executable),
        str(Path(__file__).with_name("app.py").resolve()),
    ]


def _command():
    return subprocess.list2cmdline([*executable(), ACT]) + ' "%1"'


def _registered():
    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER, REG_PATH + r"\shell\open\command"
        ) as key:
            return winreg.QueryValueEx(key, "")[0]
    except FileNotFoundError:
        return ""


def _register():
    # Only initiated by the user pressing Authorize. Do not replace a different handler.
    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, SCHEME):
            if _registered() != _command():
                raise Problem(
                    "本机已有其他程序使用星轨的回调协议。请先检查旧版本关联。"
                )
    except FileNotFoundError:
        pass
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, REG_PATH) as parent:
        winreg.SetValueEx(parent, "", 0, winreg.REG_SZ, "URL:OrbitGuide Bungie Login")
        winreg.SetValueEx(parent, "URL Protocol", 0, winreg.REG_SZ, "")
        with winreg.CreateKey(parent, r"shell\open\command") as command:
            winreg.SetValueEx(command, "", 0, winreg.REG_SZ, _command())


def _unregister():
    try:
        if _registered() != _command():
            return
        for subkey in (r"\shell\open\command", r"\shell\open", r"\shell", ""):
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, REG_PATH + subkey)
    except OSError:
        pass


class NativeCallback:
    def __init__(self, root):
        self.root = root
        self.state = None
        self.expires = 0.0

    def begin(self, client):
        self.clear()
        _register()
        self.state = secrets.token_urlsafe(32)
        self.expires = time.time() + 300
        protected_write(
            self.root / "signin.bin", {"state": self.state, "expires": self.expires}
        )
        return (
            AUTH_URL
            + "?"
            + urlencode(
                {
                    "client_id": client,
                    "response_type": "code",
                    "state": self.state,
                    "redirect_uri": REDIRECT,
                }
            )
        )

    def poll(self):
        if not self.state:
            return
        if time.time() >= self.expires:
            self.clear()
            raise Problem("登录等待超过 5 分钟。请重新打开授权页。")
        response = protected_read(self.root / "callback.bin")
        if not response:
            return
        if response.get("state") != self.state:
            (self.root / "callback.bin").unlink(missing_ok=True)
            return
        self.clear()
        if response.get("denied"):
            raise Problem("已取消 Bungie 授权。")
        return response.get("code")

    def clear(self):
        self.state = None
        self.expires = 0.0
        for name in ("signin.bin", "callback.bin"):
            (self.root / name).unlink(missing_ok=True)
        _unregister()
