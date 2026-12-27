"""Windows interactive-token task, no password or API key in task definitions."""

import sys, threading, time
from pathlib import Path
from datetime import datetime, timedelta
import pythoncom
import win32com.client

if __package__:
    from .guide_weekly import Cycle, Library, audit, c, exclusive
else:
    from guide_weekly import Cycle, Library, audit, c, exclusive
NAME = "OrbitGuide.WeeklyGuides"


def monday(now=None):
    now = now or datetime.now()
    slot = (now - timedelta(days=now.weekday())).replace(
        hour=20, minute=0, second=0, microsecond=0
    )
    return slot if now < slot else slot + timedelta(days=7)


def scheduler(enabled, exe):
    # The desktop host may have already initialized this thread as MTA.
    initialized = False
    try:
        pythoncom.CoInitializeEx(pythoncom.COINIT_APARTMENTTHREADED)
        initialized = True
    except pythoncom.com_error as e:
        if e.hresult != -2147417850:  # RPC_E_CHANGED_MODE
            raise
    try:
        _register(enabled, exe)
    finally:
        if initialized:
            pythoncom.CoUninitialize()


def _register(enabled, exe):
    service = win32com.client.Dispatch("Schedule.Service")
    service.Connect()
    folder = service.GetFolder("\\")
    old = next((task for task in folder.GetTasks(1) if task.Name == NAME), None)
    if old and old.Definition.RegistrationInfo.Author != "OrbitGuide":
        raise c.src.Problem("计划任务名称被其他程序使用")
    if not enabled:
        if old:
            folder.DeleteTask(NAME, 0)
        return
    if not exe.is_file() or exe.name.lower() != "orbitguide.exe":
        raise c.src.Problem("请用正式版设置每周运行")
    d = service.NewTask(0)
    d.RegistrationInfo.Author = "OrbitGuide"
    d.RegistrationInfo.Description = (
        "星轨每周检索公开攻略并复核原文，疑问条目等待本人审核。"
    )
    d.Principal.LogonType = 3
    d.Principal.RunLevel = 0
    d.Settings.StartWhenAvailable = True
    d.Settings.DisallowStartIfOnBatteries = False
    d.Settings.StopIfGoingOnBatteries = False
    d.Settings.ExecutionTimeLimit = "PT45M"
    d.Settings.MultipleInstances = 2
    trigger = d.Triggers.Create(3)
    trigger.DaysOfWeek = 2
    trigger.WeeksInterval = 1
    trigger.StartBoundary = monday().isoformat()
    trigger.Enabled = True
    action = d.Actions.Create(0)
    action.Path = str(exe)
    action.WorkingDirectory = str(exe.parent)
    action.Arguments = "--guide-weekly"
    folder.RegisterTaskDefinition(NAME, d, 6, "", "", 3)
    saved = folder.GetTask(NAME)
    if (
        not saved.Enabled
        or saved.Definition.Actions.Count != 1
        or saved.Definition.Actions.Item(1).Arguments != "--guide-weekly"
        or Path(saved.Definition.Actions.Item(1).Path) != exe
        or Path(saved.Definition.Actions.Item(1).WorkingDirectory) != exe.parent
    ):
        raise c.src.Problem("无法验证每周任务")


def set_enabled(lib, value, exe):
    if not value:
        lib.put(enabled=False, stop=True)
    try:
        scheduler(value, exe)
    except c.src.Problem:
        raise
    except Exception as e:
        raise c.src.Problem("Windows 未能登记或删除每周任务，请检查任务计划程序") from e
    lib.put(
        enabled=value,
        scheduled=str(exe) if value else "",
        next=int(monday().timestamp()) if value else 0,
    )


class Weekly:
    def __init__(self, root, smoke):
        self.lib = Library(root)
        self.smoke = smoke
        self.worker = None
        self.lock = threading.Lock()

    def try_start(self, force=False):
        if self.smoke:
            return
        with self.lock:
            if self.worker and self.worker.is_alive():
                return
            if not force and (
                not self.lib.get("enabled", False)
                or time.time() < self.lib.get("next", 0)
            ):
                return
            self.worker = threading.Thread(
                target=Cycle(self.lib.root).run, args=(force,), daemon=True
            )
            self.worker.start()

    def run_loop(self, event):
        while not event.is_set():
            try:
                self.try_start()
            except Exception:
                pass
            if event.wait(300):
                break

    def rpc(self, d):
        action = d.get("action")
        if action == "library":
            return self.lib.public()
        if action == "objectiveReport":
            return dict(
                latest=self.lib.get("objectiveReport"),
                lastChanges=self.lib.get("objectiveLastChanges"),
            )
        if action == "auditObjectives":
            with exclusive(self.lib.root) as available:
                if not available:
                    raise c.src.Problem("周更正在运行，请稍后复核。")
                latest = audit(self.lib)
                if latest.get("error"):
                    raise c.src.Problem(latest["error"])
                return dict(
                    latest=latest, lastChanges=self.lib.get("objectiveLastChanges")
                )
        if action == "schedule":
            if self.smoke or type(d.get("value")) is not bool:
                raise c.src.Problem("无法修改计划")
            if d["value"]:
                cfg = Cycle(self.lib.root).config
                if not c.model.is_deepseek(cfg) or not cfg.get("key"):
                    raise c.src.Problem("请先验证 DeepSeek 官方密钥")
                c.model.check_deepseek(cfg)
            set_enabled(self.lib, d["value"], Path(sys.executable))
        elif action == "review":
            self.lib.decide(d["route"], d["id"], d["decision"], d.get("step"))
        elif action == "run":
            self.try_start(True)
        elif action == "stop":
            self.lib.put(stop=True)
        elif action != "state":
            raise c.src.Problem("操作不支持")
        run = self.lib.get("run", {})
        if (
            run.get("status") == "running"
            and time.time() - run.get("heartbeat", 0) > 240
        ):
            run["status"] = "interrupted"
        return dict(
            enabled=self.lib.get("enabled", False),
            next=self.lib.get("next", 0),
            run=run,
            rows=self.lib.review_rows(),
            gaps=self.lib.gaps(),
            chinese=self.lib.gaps(chinese=True),
            history=self.lib.get("history", [])[:6],
        )
