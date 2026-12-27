"""Desktop maintenance. Worker jobs never call equipment actions or request access tokens."""

import os, sys, time, threading

if __package__:
    from . import tray, release_channel as releases
    from .meter import Meter
    from .guide_weekly import exclusive
    from .guide_schedule import scheduler
else:
    import tray, release_channel as releases
    from meter import Meter
    from guide_weekly import exclusive
    from guide_schedule import scheduler

DEFAULTS = dict(
    tray=False,
    notify=True,
    overlay=False,
    updates=True,
    backup=True,
    autodownload=False,
)


def spawn(target):
    threading.Thread(target=target, daemon=True, name="Orbit maintenance").start()


class Services:
    def __init__(self, desk, smoke):
        self.d = desk
        self.smoke = smoke
        self.root = desk.store.root
        self.prefs = {**DEFAULTS, **desk.data.get("desktop", {})}
        self.meter = Meter(self.root)
        self.tray = tray.Tray(desk)
        self.online = tray.online()
        self.game = False
        self.started = time.time()
        self.lock = threading.Lock()
        self.checking = False
        self.market = {}
        self.last_status = ""
        self.release = {}
        self.owner = ""
        self.last_backup = ""
        self.next_check = 0
        self.last_guide = desk.weekly.lib.get("run", {}).get("finished")
        self.prev_error = ""
        self.check_at = 0

    def log(self, kind, message, notify=False):
        self.d.store.log(kind, message)
        if notify and self.prefs["notify"]:
            self.tray.notify("星轨 · " + kind, message)

    def start(self):
        if self.smoke:
            return
        self.tray.start()
        if not self.tray.active and "--tray" in sys.argv:
            self.tray.show()

        def crash(args):
            self.log(
                "后台异常",
                args.exc_type.__name__ + " · " + args.thread.name.split()[0][:26],
            )

        threading.excepthook = crash
        self.log("桌面服务", "已启动 " + releases.VERSION)
        if "--after-update" in sys.argv:
            self.finish_switch()
        spawn(self.loop)

    def finish_switch(self):
        pending = self.d.store.load("system", "switch")
        if not pending or pending.get("destination") != sys.executable:
            return
        self.d.store.cache("system", "previous", pending["source"])
        self.d.store.cache("system", "package", {})
        self.d.store.cache("system", "switch", {})
        self.log("应用更新", "已切换到 " + releases.VERSION)
        if self.prefs.get("startup"):
            try:
                tray.startup(True)
            except Exception:
                self.log("应用更新", "未能更新开机启动路径，请重新设置开机启动。", True)
        try:
            if self.d.weekly.lib.get("enabled"):
                from pathlib import Path

                scheduler(True, Path(sys.executable))
                self.d.weekly.lib.put(scheduled=sys.executable)
        except Exception:
            self.log(
                "应用更新", "未能更新每周攻略任务路径，请在新版暂停后重新启用。", True
            )

    def show_auto(self):
        if self.d.keys.error or self.d.closing:
            return
        import win32gui, win32con

        hwnd = self.d.mini.native.Handle.ToInt64()
        if not win32gui.IsWindowVisible(hwnd):
            win32gui.ShowWindow(hwnd, win32con.SW_SHOWNOACTIVATE)
            self.d.send(self.d.mini, "toggle")
            self.d.command("lock")

    def monitor(self):
        net = tray.online()
        if net != self.online:
            self.online = net
            self.log("网络", "连接已恢复" if net else "当前网络不可用")
            if net:
                self.d.account.rpc("refresh")
                self.next_check = 0
        if self.prefs["overlay"]:
            current = tray.game_open()
            if current and not self.game:
                self.show_auto()
            self.game = current
        else:
            self.game = False
        if self.prefs["backup"] and self.last_backup != time.strftime("%Y-%m-%d"):
            self.d.store.backup()
            self.last_backup = time.strftime("%Y-%m-%d")
        if net and time.time() >= self.next_check:
            self.next_check = time.time() + 86400
            spawn(self.check)
        status = self.d.weekly.lib.get("run", {})
        if status.get("finished") and status["finished"] != self.last_guide:
            self.last_guide = status["finished"]
            self.log(
                "攻略任务",
                (
                    "入库 "
                    + str(status["automatic"])
                    + " 条关联，待审 "
                    + str(status["review"])
                    + " 条"
                    if status["status"] == "complete"
                    else "本轮未全部完成，请查看运行记录"
                ),
                True,
            )
        with self.d.account.lock:
            a = self.d.account
            scope = (a.owner, a.selected, a.characters)
            stock = {s["id"]: s["expiresAt"] for s in a.shops} if not a.cached else {}
            err = a.renew_error or a.error
        if err != self.prev_error:
            self.prev_error = err
            if err:
                self.log(
                    "账号同步",
                    (
                        "需要重新授权"
                        if "授权" in err or "登录" in err
                        else "同步暂时失败，详见我的守护者"
                    ),
                    True,
                )
        if scope != self.owner:
            self.owner = scope
            self.market = {}
        if stock:
            if "xur" in stock and stock.get("xur") != self.market.get("xur"):
                self.log("商店轮换", "检测到仄的在售商品，可在商店轮换查看。", True)
            elif self.market and any(
                k in self.market and self.market[k] != v for k, v in stock.items()
            ):
                self.log("商店轮换", "角色商店已刷新", True)
            self.market = stock

    def loop(self):
        while not self.d.stop.is_set():
            try:
                self.monitor()
                self.last_status = ""
            except Exception as ex:
                msg = type(ex).__name__
                if self.last_status != msg:
                    self.log("服务检查", msg)
                self.last_status = msg
            self.d.stop.wait(12)

    def check(self):
        if not self.lock.acquire(False):
            return
        self.checking = True
        try:
            self.check_at = int(time.time())
            self.d.manifest.check()
            if self.prefs["updates"]:
                self.release = releases.latest()
                if self.release.get("available"):
                    self.log("应用更新", self.release["status"], True)
                    if self.prefs["autodownload"] and not self.d.store.load(
                        "system", "package"
                    ):
                        self.stage()
            else:
                self.release = {}
            self.log("版本检查", self.release.get("status", "已检查 Bungie 数据版本"))
        except Exception as e:
            self.release = dict(status="检查暂时失败 · " + type(e).__name__)
            self.log("版本检查", self.release["status"])
        finally:
            self.checking = False
            self.lock.release()

    def stage(self):
        info = releases.download(self.root)
        self.d.store.cache("system", "package", info)
        self.log("应用更新", "新版本已校验，请在服务中心确认安装。", True)

    def switch(self, key):
        store = self.d.store
        dst = store.load("system", key)
        if self.d.manifest.status()["busy"]:
            raise ValueError("请先完成或取消图鉴更新。")
        if not dst:
            raise ValueError("未找到可切换的程序")
        exe = releases.verified_exe(dst)
        if not self.d.main.create_confirmation_dialog(
            "切换星轨版本",
            "将创建备份，关闭当前软件并打开 "
            + dst["version"]
            + "。请先保存草稿。确认继续？",
        ):
            return
        with exclusive(self.root) as free:
            if not free:
                raise ValueError("攻略更新正在运行，请稍后重试。")
            prior = releases.current()
            store.backup(True)
            exe = releases.verified_exe(dst)
            store.cache("system", "switch", dict(source=prior, destination=str(exe)))
            try:
                os.startfile(str(exe), arguments="--after-update")
            except OSError:
                store.cache("system", "switch", {})
                raise ValueError("无法启动目标版本，当前安装保持不变。")
        self.d.exit()

    def state(self):
        account = self.d.account
        lib = self.d.weekly.lib
        latest = lib.get("run", {})
        with account.lock:
            flags = dict(
                signed=bool(
                    account.client and account.client.session["expires"] > time.time()
                ),
                busy=account.busy,
                cached=account.cached,
                throttle=(
                    max(0, int(account.client.after - time.monotonic()))
                    if account.client
                    else 0
                ),
                updated=account.updated,
                follow=account.follow,
                activity=account.activity_updated,
                stock=len(account.shops),
                error=account.error
                or account.shop_error
                or account.activity_error
                or account.renew_error,
            )
        return dict(
            prefs={**self.prefs, "startup": False if self.smoke else tray.startup()},
            online=self.online,
            game=self.game,
            version=releases.VERSION,
            meter=self.meter.status(),
            events=self.d.store.events(),
            backups=self.d.store.list_backups(),
            definitions=self.d.manifest.status(),
            release=self.release,
            checked=self.check_at,
            checking=self.checking,
            tray=self.tray.active,
            weekly=dict(
                enabled=lib.get("enabled", False),
                next=lib.get("next", 0),
                running=latest.get("status") == "running"
                and time.time() - latest.get("heartbeat", 0) < 240,
            ),
            account=flags,
            cache=sum(
                x.stat().st_size
                for x in (self.root / "guide-search-cache").glob("*.json")
                if x.is_file()
            ),
            staged=self.d.store.load("system", "package").get("version"),
            previous=self.d.store.load("system", "previous").get("version"),
        )

    def rpc(self, detail):
        action = detail.get("action")
        if self.smoke and action not in ("state", "backup"):
            raise ValueError("自检模式不更改系统设置")
        if action == "prefs":
            k = detail["key"]
            v = detail["value"]
            if type(v) != bool:
                raise ValueError("选项无效")
            if k == "startup":
                tray.startup(v)
                self.prefs["startup"] = v
                self.d.store.save(self.d.owner, "desktop", self.prefs)
            elif k in DEFAULTS:
                self.prefs[k] = v
                if k == "updates" and not v:
                    self.prefs["autodownload"] = False
                    self.release = {}
                self.d.store.save(self.d.owner, "desktop", self.prefs)
                self.d.data["desktop"] = self.prefs
            else:
                raise ValueError("未知开关")
        elif action == "budget":
            self.meter.update(detail["caps"])
        elif action == "backup":
            self.d.store.backup(True)
        elif action == "folder":
            os.startfile(str(self.d.store.backups))
        elif action == "check":
            self.check()
        elif action == "notify":
            self.tray.notify("星轨 · 通知", "已连接 Windows 通知区域。")
        elif action == "clear":
            with exclusive(self.root) as free:
                if not free:
                    raise ValueError("请等待当前攻略更新结束")
                for f in (self.root / "guide-search-cache").glob("*.json"):
                    if (
                        f.is_file()
                        and f.resolve().parent == self.root / "guide-search-cache"
                    ):
                        f.unlink()
                self.log("清理缓存", "已清除搜索缓存，攻略与账号数据不受影响。")
        elif action == "restore":
            if self.d.main.create_confirmation_dialog(
                "确认恢复",
                "将备份中的机制图合并至本机，覆盖同名图片。以备份替换所有账号的本地笔记、偏好、配装和攻略审核记录。将先备份当前数据。继续？",
            ):
                with exclusive(self.root) as free:
                    if not free:
                        raise ValueError("请等待当前攻略更新结束")
                    self.d.store.restore(detail["name"])
                self.d.reload_state()
                self.d.keys.error = self.d.keys.update(self.d.data["keys"])
        elif action == "definitions":
            if self.d.manifest.status()[
                "available"
            ] and self.d.main.create_confirmation_dialog(
                "更新图鉴",
                "从 Bungie 下载有变动的组件并重建本地图鉴，首次可能需要数百 MB。重启后生效。",
            ):
                self.d.manifest.update()
        elif action == "cancel-definitions":
            self.d.manifest.cancel()
        elif action == "stage":
            with self.lock:
                self.stage()
        elif action in ("previous", "package"):
            self.switch(action)
        elif action == "diagnostic":
            self.log("界面异常", "已隔离发生错误的组件，请重新打开该页面。")
        elif action != "state":
            raise ValueError("未知服务请求")
        return self.state()
