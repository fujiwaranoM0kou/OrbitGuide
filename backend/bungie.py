"""Bungie OAuth and official Platform services for the Windows desktop."""

from __future__ import annotations
import re
import time
import threading
import webbrowser
from copy import deepcopy
from datetime import UTC, datetime
from pathlib import Path
import requests

if __package__:
    from .personal import Personal, GUEST, account_id
    from .oauth_native import (
        NativeCallback,
        Problem,
        Reauthorize,
        TOKEN_URL,
        REDIRECT,
        check_app,
        protected_read,
        protected_write,
    )
    from .operations import query, equipment_plan
    from .career import fetch_career
    from .world import fetch_world
    from .profile_data import (
        ACTIVITY_TTL,
        fetch_profile,
        fetch_activity,
        fetch_history,
        timestamp,
    )
    from .official_vendors import fetch_official_shops
else:
    from personal import Personal, GUEST, account_id
    from oauth_native import (
        NativeCallback,
        Problem,
        Reauthorize,
        TOKEN_URL,
        REDIRECT,
        check_app,
        protected_read,
        protected_write,
    )
    from operations import query, equipment_plan
    from career import fetch_career
    from world import fetch_world
    from profile_data import (
        ACTIVITY_TTL,
        fetch_profile,
        fetch_activity,
        fetch_history,
        timestamp,
    )
    from official_vendors import fetch_official_shops

HOST = "https://www.bungie.net/Platform"
MEMBERS = "/User/GetMembershipsForCurrentUser/"
PLATFORMS = {
    1: "Xbox",
    2: "PlayStation",
    3: "Steam",
    5: "Stadia",
    6: "Epic",
    10: "Demon",
    254: "Bungie.net",
}


def iso(stamp):
    return datetime.fromtimestamp(stamp, UTC).isoformat(timespec="seconds")


def public_message(exc):
    if isinstance(exc, Problem):
        return str(exc)
    if isinstance(exc, requests.RequestException):
        return "暂时无法连接 Bungie。请检查网络，稍后重试。"
    if isinstance(exc, OSError):
        return "无法访问本机授权配置，请检查当前 Windows 用户权限。"
    return "暂时无法解析 Bungie 的回复，请稍后再试。"


def exchange(app, code=None, prior=None):
    data = {"client_id": app["client"]}
    if app.get("secret"):
        data["client_secret"] = app["secret"]
    if prior:
        if not renewable(app, prior):
            raise Reauthorize("续期凭证已失效，请重新登录。")
        data.update(grant_type="refresh_token", refresh_token=prior["refresh"])
    else:
        data.update(grant_type="authorization_code", code=code, redirect_uri=REDIRECT)
    res = requests.post(
        TOKEN_URL,
        data=data,
        headers={"Accept": "application/json"},
        allow_redirects=False,
        timeout=(5, 12),
    )
    if res.status_code in (400, 401, 403):
        raise Reauthorize("Bungie 授权无效，请核对应用类型和配置并重新登录。")
    if res.status_code != 200:
        raise Problem("Bungie 授权服务暂不可用。")
    return token_reply(res.json(), app, prior)


def renewable(app, s):
    return bool(
        app.get("secret")
        and s.get("refresh")
        and s.get("refreshUntil", 0) > time.time()
    )


def token_reply(result, app, prior=None):
    token = result.get("access_token")
    seconds = int(result.get("expires_in", 0))
    if (
        not isinstance(token, str)
        or not token
        or seconds <= 0
        or str(result.get("token_type", "Bearer")).lower() != "bearer"
    ):
        raise Problem("授权回复不完整，请重新登录。")
    now = time.time()
    saved = dict(prior or {})
    uid = str(result.get("membership_id") or saved.get("uid") or "")
    if prior and saved.get("uid") and saved["uid"] != uid:
        raise Reauthorize("授权账号发生变化，请重新登录。")
    saved.update(
        token=token,
        expires=now + seconds,
        renewAt=now + seconds - min(180, seconds / 4),
        uid=uid,
    )
    if app.get("secret") and result.get("refresh_token"):
        ttl = int(result.get("refresh_expires_in", 0))
        saved.update(refresh=result["refresh_token"], refreshUntil=now + ttl)
    return saved


class Platform:
    """Only fixed Bungie hosts and operations. Reject redirects."""

    def __init__(self, app, session):
        self.app = app
        self.session = session
        self.after = 0

    def get(self, path, params=None):
        return self._request(path, params)

    def post(self, path, body):
        return self._request(path, body=body)

    def _request(self, path, params=None, body=None):
        if (
            not re.fullmatch(r"/[a-zA-Z0-9%~./_-]+", path)
            or ".." in path
            or "//" in path
        ):
            raise Problem("接口地址不正确。")
        if self.session and time.time() >= self.session["expires"]:
            raise Reauthorize("Bungie 授权已到期，请重新登录。")
        if time.monotonic() < self.after:
            raise Problem("Bungie 要求降低刷新频率，请稍后重试。")
        headers = {"Accept": "application/json", "Accept-Language": "zh-CHS"}
        if self.app:
            headers["X-API-Key"] = self.app["key"]
        elif path not in ("/Destiny2/Manifest/", "/Settings/"):
            raise Problem("请先在「我的守护者」配置自己的 Bungie 应用。")
        if self.session:
            headers["Authorization"] = "Bearer " + self.session["token"]
        response = requests.request(
            "POST" if body is not None else "GET",
            HOST + path,
            params=params,
            json=body,
            headers=headers,
            allow_redirects=False,
            timeout=(5, 20),
        )
        if response.status_code == 401:
            if not self.session:
                raise Problem("这个接口需要授权，请先登录 Bungie。")
            raise Reauthorize("授权已失效，请核对应用配置后重新登录。")
        if response.status_code == 429:
            retry = response.headers.get("Retry-After", "60")
            self.after = time.monotonic() + min(
                3600, max(10, int(retry) if retry.isdigit() else 60)
            )
            raise Problem("Bungie 正在限制刷新频率，已暂停请求，稍后将自动重试。")
        if response.status_code == 403:
            if body is not None and path.startswith("/Destiny2/Actions/"):
                raise Problem(
                    "Bungie 拒绝了装备操作。请确认应用已获 MoveEquipDestinyItems 权限并重新授权。"
                )
            raise Problem("Bungie 拒绝了请求，请核对 API Key 和读取权限。")
        if response.status_code != 200:
            if body is not None and path.startswith("/Destiny2/Actions/"):
                raise Problem("未能确认操作结果，请先同步装备或在游戏中核对。")
            raise Problem("Bungie 服务暂时不可用，稍后将自动重试。")
        payload = response.json()
        if not isinstance(payload, dict):
            raise Problem("Bungie 暂时没有返回有效数据。")
        wait = payload.get("ThrottleSeconds", 0)
        if isinstance(wait, (float, int)) and wait > 0:
            self.after = time.monotonic() + min(3600, wait)
        if payload.get("ErrorCode") != 1 or "Response" not in payload:
            reason = payload.get("ErrorStatus", "")
            if reason in (
                "AccessTokenHasExpired",
                "WebAuthRequired",
                "AuthorizationCodeInvalid",
                "AuthorizationRecordNotFound",
            ):
                raise Reauthorize("Bungie 登录已过期，请重新授权。")
            if reason in (
                "ApiKeyInvalid",
                "ApiNotCurrentlyAvailable",
                "ApiKeyDisabled",
                "ApiKeyMissingFromRequest",
            ):
                raise Problem("应用密钥不可用，请核对开发者门户的配置。")
            if reason in (
                "DestinyPrivacyRestriction",
                "InsufficientScope",
                "DestinyAccountNotFound",
            ):
                raise Problem("请核对所选平台、账号隐私和应用所需权限。")
            if re.fullmatch(r"[a-zA-Z0-9_]{1,95}", str(reason)) and reason:
                raise Problem("Bungie 返回错误 " + reason + "。")
            raise Problem("Bungie 没有返回所需数据。")
        return payload["Response"]


def memberships(raw):
    choices = []
    primary = str(raw.get("primaryMembershipId") or "")
    for member in raw.get("destinyMemberships") or []:
        mid = str(member.get("membershipId") or "")
        typ = member.get("membershipType")
        if (
            not mid.isdigit()
            or int(mid) == 0
            or not isinstance(typ, int)
            or typ <= 0
            or typ == 254
        ):
            continue
        if not primary and member.get("crossSaveOverride") == typ:
            primary = mid
        name = (
            member.get("bungieGlobalDisplayName")
            or member.get("displayName")
            or "守护者"
        )
        code = member.get("bungieGlobalDisplayNameCode")
        if code is not None:
            name += f"#{str(code).zfill(4)}"
        choices.append(
            {
                "id": mid,
                "type": typ,
                "name": name,
                "platform": PLATFORMS.get(typ, f"平台 {typ}"),
            }
        )
    if not choices:
        raise Problem("没有找到已关联的命运 2 角色。请在 Bungie.net 核对账号。")
    for m in choices:
        m["primary"] = m["id"] == primary
    return sorted(choices, key=lambda m: (not m["primary"], m["type"] != 3))


class Account:
    """One network worker for both windows. In-flight responses are scoped to a session."""

    def __init__(self, root: Path, notify, store=None):
        self.root = root
        self.notify = notify
        self.store = store or Personal(root)
        self.owner = self.store.active()
        self.renew_retry = 0
        self.renew_error = ""
        self.auth = NativeCallback(root)
        self.lock = threading.RLock()
        self.wake = threading.Event()
        self.stopped = False
        self.epoch = 0
        self.public = Platform({}, None)
        self.writing = threading.Lock()
        self.client = None
        self.error = ""
        self.config = {}
        self.selected = ""
        self.follow = True
        self._clear_data()
        try:
            self.config = protected_read(root / "application.bin")
            session = self.store.load(self.owner, "session")
            legacy = root / "session.bin"
            if self.config and legacy.exists():
                old = protected_read(legacy)
                if old and not session and old.get("expires", 0) > time.time():
                    session = old
                    if old.get("membership"):
                        self.owner = account_id(old["membership"])
                        self.store.select(self.owner, old)
                if self.owner != GUEST or old.get("expires", 0) <= time.time():
                    legacy.unlink(missing_ok=True)
                if not session:
                    self.error = "上次登录已到期，请重新授权。"
            if self.config and session:
                self._resume(session)
        except Exception as e:
            self.error = public_message(e)

    def _resume(self, session):
        self.renew_retry = 0
        self.renew_error = ""
        self.selected = session.get("membership", "")
        self.follow = session.get("follow", True)
        self.characters = session.get("character", "")
        if session.get("expires", 0) > time.time() or renewable(self.config, session):
            self.client = Platform(self.config, session)
        else:
            self.error = "上次登录已到期，请重新授权。"
            if self.owner != GUEST and ("token" in session or "refresh" in session):
                self._expire()
        self._restore()

    def _restore(self):
        if self.owner == GUEST or not self.selected:
            return
        cache = self.store.load(self.owner, "profile-" + self.selected)
        if cache and (
            not self.characters or self.characters == cache["profile"]["characterId"]
        ):
            self.profile = {**cache["profile"], "activity": None}
            self.updated = cache["updated"]
            self.shops = cache.get("shops", [])
            self.history = cache.get("history", [])
            self.cached = True

    def _save_profile(self):
        if not self.profile or self.cached or self.owner == GUEST:
            return
        try:
            self.store.cache(
                self.owner,
                "profile-" + self.selected,
                dict(
                    profile={
                        k: v
                        for k, v in self.profile.items()
                        if k not in ("guideActivity", "activity")
                    },
                    updated=self.updated,
                    history=self.history,
                    shops=self.shops,
                ),
            )
        except Exception:
            self.store.warning = "本次离线快照保存失败。"

    def _clear_data(self, *, profile_retry=False):
        self.cached = False
        self.profile = None
        if not profile_retry:
            self.characters = ""
            self.last_activity_minted = 0
        self.accounts = []
        self.history = []
        self.history_error = ""
        self.shops = []
        self.shop_error = ""
        self.updated = ""
        self.live_activity = None
        self.activity_updated = ""
        self.activity_error = ""
        self.busy = False
        self.next_profile = self.next_activity = self.next_shops = 0
        self.refresh_requested = -10

    def _record_activity(self, live):
        # Keep evidence out of the vault profile, persisted snapshots and
        # stale responses from a different GetProfile component set.
        now = time.time()
        self.activity_updated = iso(now)
        self.live_activity = None
        if not self.follow:
            return
        if not live:
            # An orbit or ambiguous poll ends the old run. Do not resurrect
            # it if a subsequent request serves an earlier cached generation.
            self.last_activity_minted = max(self.last_activity_minted, now)
            return
        minted = timestamp(live.get("mintedAt"))
        if minted and (minted < self.last_activity_minted or minted > now + 30):
            return
        if minted:
            self.last_activity_minted = minted
        self.live_activity = live

    def snapshot(self, mini=False):
        with self.lock:
            signed = (
                self.client is not None and self.client.session["expires"] > time.time()
            )
            live = self.live_activity
            if live:
                seen = timestamp(self.activity_updated)
                source = timestamp(live.get("mintedAt", self.activity_updated))
                if (
                    self.activity_error
                    or min(seen, source) <= time.time() - ACTIVITY_TTL
                ):
                    live = None
            v = {
                "configured": bool(self.config),
                "cached": bool(self.cached),
                "confidential": bool(self.config.get("secret")),
                "renewable": bool(
                    self.client and renewable(self.config, self.client.session)
                ),
                "renewError": self.renew_error,
                "readWarning": self.store.warning,
                "owner": self.owner,
                "signed": signed,
                "waiting": bool(self.auth.state),
                "busy": self.busy,
                "updated": self.updated,
                "activityUpdated": self.activity_updated,
                "activity": (
                    live
                    if self.profile and self.follow and not self.cached and signed
                    else None
                ),
                "error": self.error,
                "activityError": self.activity_error,
                "shopError": self.shop_error,
                "follow": self.follow,
                "redirect": REDIRECT,
                "waitingUntil": self.auth.expires,
                "expires": self.client.session.get("expires") if signed else None,
            }
            if not mini:
                v.update(
                    slots=self.store.slots(),
                    accounts=self.accounts,
                    selected=self.selected,
                    profile=self.profile,
                    history=self.history,
                    historyError=self.history_error,
                )
            return v

    def market(self):
        with self.lock:
            shops = [
                s
                for s in self.shops
                if datetime.fromisoformat(s["expiresAt"]).timestamp() > time.time()
            ]
            active = (
                self.client is not None and self.client.session["expires"] > time.time()
            )
            return dict(
                busy=bool(
                    active
                    and not self.shop_error
                    and (self.busy or (self.profile and self.next_shops == 0))
                ),
                cached=bool(self.cached),
                error=self.shop_error or self.error,
                market=(
                    {"updatedAt": max(s["asOf"] for s in shops), "shops": shops}
                    if (active or self.cached) and shops
                    else None
                ),
            )

    def consult(self, section, detail, confirm=None):
        action = detail.get("action", "")
        arg = detail.get("arg") or ""
        with self.lock:
            epoch = self.epoch
            client = self.client
            profile = self.profile
            history = self.history
            member = next((m for m in self.accounts if m["id"] == self.selected), None)
            if self.public.app != self.config:
                self.public = Platform(self.config, None)
            public = self.public
        try:
            if section == "world":
                result = fetch_world(public.get, action, arg)
            elif section == "api":
                source = (
                    public
                    if action in ("Destiny2.GetDestinyManifest", ".GetCommonSettings")
                    else (client or public)
                )
                result = query(source, action, arg or {})
            elif self.cached:
                raise Problem("离线快照仅供查阅，请先恢复同步。")
            elif not client or not member or not profile:
                raise Problem("请先登录并同步角色。")
            elif section == "career":
                result = fetch_career(
                    client.get,
                    member["type"],
                    member["id"],
                    profile["characterId"],
                    profile,
                    history,
                    action,
                    arg,
                )
            elif section == "equipment" and confirm:
                if not self.writing.acquire(False):
                    raise Problem("上一次装备操作尚未结束。")
                try:
                    calls, message = equipment_plan(profile, member, action, arg)
                    if action == "equipLoadout":
                        confirmed_loadouts = deepcopy(profile["loadouts"])
                    if not confirm(message):
                        return {"cancelled": True}
                    if action in ("vaultSet", "equipLoadout"):
                        # Refresh after native confirmation. Recompute against the selected member
                        # before any mutation, even if the desktop is between polling cycles.
                        fresh = fetch_profile(
                            client.get,
                            member["type"],
                            member["id"],
                            profile["characterId"],
                            with_quests=False,
                        )
                        if equipment_plan(fresh, member, action, arg) != (
                            calls,
                            message,
                        ):
                            raise Problem("配装或库存已变化，本次未执行，请重新同步。")
                        if (
                            action == "equipLoadout"
                            and fresh.get("loadouts") != confirmed_loadouts
                        ):
                            raise Problem("游戏内配装已变化，请重新同步。")
                    with self.lock:
                        if (
                            self.epoch != epoch
                            or self.client is not client
                            or self.error
                            or self.cached
                            or not self.profile
                            or (
                                action == "equipLoadout"
                                and self.profile.get("loadouts") != confirmed_loadouts
                            )
                            or equipment_plan(self.profile, member, action, arg)
                            != (calls, message)
                        ):
                            raise Problem("当前角色或物品已变化，请重新同步。")
                    try:
                        for step, (path, body) in enumerate(calls):
                            if step:
                                if action == "vaultSet":
                                    time.sleep(0.55)
                                with self.lock:
                                    if (
                                        self.epoch != epoch
                                        or self.client is not client
                                        or self.cached
                                        or self.error
                                    ):
                                        if action in ("vaultBatch", "vaultSet"):
                                            raise Problem(
                                                f"账号或同步状态变化，批量操作已停止，已确认 {step}/{len(calls)} 次请求。请重新同步。"
                                            )
                                        raise Problem(
                                            "账号状态已变化，第一步已存入保险库，请同步后核对。"
                                        )
                            try:
                                outcome = client.post(path, body)
                            except Reauthorize as exc:
                                if action in ("vaultBatch", "vaultSet"):
                                    raise Reauthorize(
                                        f"登录已过期，已确认 {step}/{len(calls)} 次请求。请重新授权并同步。"
                                    ) from exc
                                raise
                            except Exception as exc:
                                if action == "vaultSet":
                                    raise Problem(
                                        f"配装已停，已确认 {step}/{len(calls)} 次请求。请核对物品位置与插槽。"
                                        + public_message(exc)
                                    ) from exc
                                if action == "vaultBatch":
                                    transit = (
                                        "该物品可能仍在保险库。"
                                        if step
                                        and calls[step - 1][1]["itemId"]
                                        == body["itemId"]
                                        else ""
                                    )
                                    raise Problem(
                                        f"批量操作已停，已确认 {step}/{len(calls)} 次请求。请同步核对实例 {body['itemId']}。"
                                        + transit
                                        + public_message(exc)
                                    ) from exc
                                if step:
                                    raise Problem(
                                        "已存入保险库，未能确认取出结果。请同步后核对。"
                                        + public_message(exc)
                                    ) from exc
                                raise
                            if action == "vaultSet" and "itemIds" in body:
                                results = (
                                    outcome.get("equipResults")
                                    if isinstance(outcome, dict)
                                    else None
                                )
                                confirmed = {
                                    str(r.get("itemInstanceId"))
                                    for r in results or []
                                    if isinstance(r, dict) and r.get("equipStatus") == 1
                                }
                                if confirmed != set(body["itemIds"]):
                                    raise Problem(
                                        f"已确认穿戴 {len(confirmed.intersection(body['itemIds']))}/{len(body['itemIds'])} 件，后续插槽操作已停止。请同步核对。"
                                    )
                        if action == "equipMany":
                            results = (
                                outcome.get("equipResults", [])
                                if isinstance(outcome, dict)
                                else []
                            )
                            good = sum(r.get("equipStatus") == 1 for r in results)
                            if good != len(arg):
                                raise Problem(
                                    f"批量穿戴已确认 {good}/{len(arg)} 件成功，请按同步结果核对。"
                                )
                    except requests.RequestException:
                        raise Problem(
                            "未收到装备操作结果，请先同步或在游戏中确认，不要连续提交。"
                        )
                    result = True
                finally:
                    self.writing.release()
                    with self.lock:
                        if self.epoch == epoch:
                            self.next_profile = self.next_shops = 0
                            self.wake.set()
            else:
                raise Problem("未识别的操作。")
            with self.lock:
                if epoch != self.epoch:
                    raise Problem("登录或所选角色已改变，请重新查询。")
            return {"data": result}
        except Exception as e:
            if isinstance(e, Reauthorize):
                with self.lock:
                    if self.epoch == epoch:
                        if self.client is client:
                            self._expire()
                        self.error = public_message(e)
                self.notify()
            return {"error": public_message(e)}

    def _expire(self):
        if self.client and renewable(self.config, self.client.session):
            self.client.session["expires"] = 0
            self.client.session["renewAt"] = 0
            self.wake.set()
        else:
            self.client = None
            self.epoch += 1
            self.busy = False
            if self.owner != GUEST:
                saved = self.store.load(self.owner, "session")
                self.store.select(
                    self.owner,
                    {
                        k: v
                        for k, v in saved.items()
                        if k in ("label", "membership", "follow", "character", "uid")
                    },
                )
        if self.profile:
            self.profile = {**self.profile, "activity": None}
            self.cached = True

    def _disconnect(self, forget=False, all_slots=False):
        self.epoch += 1
        self.client = None
        self._clear_data()
        self.selected = ""
        self.follow = True
        self.renew_error = self.error = ""
        if self.auth.state:
            self.auth.clear()
        if forget:
            self.store.forget(self.owner, all_slots)
        self.owner = GUEST
        self.store.select(self.owner)
        (self.root / "session.bin").unlink(missing_ok=True)

    def _persist(self):
        if self.client:
            session = self.client.session
            label = next(
                (m["name"] for m in self.accounts if m["id"] == self.selected),
                session.get("label", ""),
            )
            session.update(
                membership=self.selected,
                follow=self.follow,
                character=self.characters,
                label=label,
            )
            if self.owner == GUEST:
                protected_write(self.root / "session.bin", session)
            else:
                self.store.select(self.owner, session)
                (self.root / "session.bin").unlink(missing_ok=True)

    def rpc(self, command, arg=None):
        with self.lock:
            try:
                if command == "configure":
                    new = check_app(
                        arg.get("client", "").strip(), arg.get("key", "").strip()
                    )
                    secret = (arg.get("secret") or "").strip()
                    if secret:
                        if not re.fullmatch(r"[!-~]{8,256}", secret):
                            raise Problem("请核对 Confidential 应用的密钥格式。")
                        new["secret"] = secret
                    protected_write(self.root / "application.bin", new)
                    self._disconnect(True, True)
                    self.config = new
                elif command == "login":
                    if not self.config:
                        raise Problem("请先配置 Bungie 应用。")
                    self._disconnect()
                    target = self.auth.begin(self.config["client"])
                    if not webbrowser.open(target, new=2):
                        self.auth.clear()
                        raise Problem("系统浏览器无法打开，请检查默认浏览器。")
                elif command == "switch":
                    if not isinstance(arg, str) or not any(
                        m["id"] == arg for m in self.store.slots()
                    ):
                        raise Problem("该账号未保存在本机。")
                    session = self.store.load(arg, "session")
                    self._disconnect()
                    self.owner = arg
                    self.store.select(arg)
                    self._resume(session)
                elif command == "remove":
                    if not any(m["id"] == arg for m in self.store.slots()):
                        raise Problem("未找到该账号。")
                    if self.owner == arg:
                        self._disconnect(True)
                    else:
                        self.store.forget(arg)
                elif command in ("cancel", "logout", "forget"):
                    self._disconnect(command != "cancel", command == "forget")
                    if command == "forget":
                        self.config = {}
                        (self.root / "application.bin").unlink(missing_ok=True)
                elif command == "membership":
                    if not self.client or not any(
                        m["id"] == arg for m in self.accounts
                    ):
                        raise Problem("请选择已关联的平台。")
                    self.epoch += 1
                    choices = self.accounts
                    self._clear_data()
                    self.accounts = choices
                    self.selected = arg
                    self.characters = self.store.load(self.owner, "choice-" + arg).get(
                        "character", ""
                    )
                    self._restore()
                    self.error = ""
                    self._persist()
                elif command == "character":
                    if not self.profile or not any(
                        c["id"] == arg for c in self.profile["characters"]
                    ):
                        raise Problem("角色不可用，请刷新。")
                    self.epoch += 1
                    self.characters = arg
                    self.store.cache(
                        self.owner, "choice-" + self.selected, {"character": arg}
                    )
                    self._persist()
                    self.cached = False
                    self.shops = []
                    self.profile = None
                    self.live_activity = None
                    self.updated = ""
                    self.history = []
                    self.activity_updated = ""
                    self.activity_error = self.shop_error = self.history_error = (
                        self.error
                    ) = ""
                    self.next_profile = self.next_shops = self.next_activity = 0
                    self.busy = False
                elif command == "follow":
                    self.follow = bool(arg)
                    self.activity_updated = ""
                    self.live_activity = None
                    self._persist()
                    self.next_activity = 0
                elif command == "refresh":
                    if time.monotonic() - self.refresh_requested >= 10:
                        self.refresh_requested = time.monotonic()
                        self.next_profile = self.next_shops = 0
                else:
                    raise Problem("不支持的操作。")
                self.wake.set()
                return ""
            except Exception as exc:
                if command == "login" and self.auth.state:
                    self.auth.clear()
                return public_message(exc)

    def start(self):
        threading.Thread(target=self._run, daemon=True, name="Bungie Sync").start()

    def close(self):
        with self.lock:
            self.stopped = True
            self.epoch += 1
            if self.auth.state:
                self.auth.clear()
            self.wake.set()

    def _next(self):
        if self.auth.state:
            code = self.auth.poll()
            if code:
                return ("exchange", code)
        if not self.client:
            return
        s = self.client.session
        if renewable(self.config, s) and time.time() >= s.get(
            "renewAt", s["expires"] - 180
        ):
            if time.time() >= self.renew_retry:
                return ("renew", None)
            if time.time() >= s["expires"]:
                return
        if self.client.session["expires"] <= time.time():
            raise Reauthorize("Bungie 授权已到期，请重新登录。")
        now = time.monotonic()
        if self.client.after > now:
            return
        if now >= self.next_profile:
            return ("profile", None)
        if self.cached:
            return
        if self.profile and self.follow and now >= self.next_activity:
            return ("activity", None)
        if self.profile and now >= self.next_shops:
            return ("shops", None)

    def _one(self):
        with self.lock:
            job = self._next()
            if not job:
                return False
            what, arg = job
            client = self.client
            app = self.config
            epoch = self.epoch
            choices = self.accounts
            selected = self.selected
            cid = self.characters
            p = self.profile
            follow = self.follow
            if what == "shops":
                self.next_shops = 0
            if what in ("exchange", "profile"):
                self.busy = True
        if what in ("exchange", "profile"):
            self.notify()
        try:
            if what == "renew":
                token = exchange(app, prior=client.session)
                with self.lock:
                    if epoch != self.epoch:
                        return True
                    self.client = Platform(app, token)
                    self.renew_retry = 0
                    self.renew_error = self.error = ""
                    self.next_profile = 0
                    self._persist()
            elif what == "exchange":
                token = exchange(app, arg)
                with self.lock:
                    if epoch != self.epoch:
                        return True
                    if token.get("uid"):
                        self.owner = account_id(token["uid"])
                        old = self.store.load(self.owner, "session")
                        self.selected = old.get("membership", "")
                        self.characters = old.get("character", "")
                        self.follow = old.get("follow", True)
                        token["label"] = old.get("label", "")
                    self.client = Platform(app, token)
                    self._persist()
            else:
                get = client.get
                if not choices:
                    result = get(MEMBERS)
                    choices = memberships(result)
                    with self.lock:
                        if epoch != self.epoch:
                            return True
                        self.accounts = choices
                        if self.owner == GUEST:
                            self.owner = account_id(
                                (result.get("bungieNetUser") or {}).get("membershipId")
                                or choices[0]["id"]
                            )
                        self.selected = next(
                            (m["id"] for m in choices if m["id"] == selected),
                            choices[0]["id"],
                        )
                        if self.selected != selected:
                            self.last_activity_minted = 0
                        selected = self.selected
                        if not self.characters:
                            cid = self.characters = self.store.load(
                                self.owner, "choice-" + selected
                            ).get("character", "")
                        self._persist()
                member = next(m for m in choices if m["id"] == selected)
                ctx = (get, member["type"], member["id"])
                if what == "profile":
                    profile = fetch_profile(*ctx, cid, with_quests=follow)
                    if not profile.get("characters") or not profile.get("characterId"):
                        raise Problem("没有找到角色，请切换平台或检查读取权限。")
                    with self.lock:
                        if epoch != self.epoch:
                            return True
                        if p and p["characterId"] != profile["characterId"]:
                            self.history = []
                            self.shops = []
                            self.shop_error = self.history_error = ""
                            self.next_shops = 0
                        self._record_activity(profile.pop("guideActivity", None))
                        self.profile = profile
                        self.cached = False
                        self.updated = self.activity_updated
                        self.error = self.activity_error = ""
                        self.next_profile = time.monotonic() + 300
                        self.next_activity = time.monotonic() + 40
                        self.busy = False
                    self.notify()
                    try:
                        history = fetch_history(*ctx, profile["characterId"])
                        err = ""
                    except Reauthorize:
                        raise
                    except Exception as exc:
                        history = []
                        err = public_message(exc)
                    with self.lock:
                        if epoch != self.epoch:
                            return True
                        self.history = history
                        self.history_error = err
                        self._save_profile()
                elif what == "activity":
                    activity, live = fetch_activity(
                        *ctx, p["characterId"], with_guide=True, with_quests=True
                    )
                    with self.lock:
                        if epoch != self.epoch:
                            return True
                        self.profile = {**p, "activity": activity}
                        self._record_activity(live)
                        self.next_activity = time.monotonic() + 40
                        self.activity_error = ""
                elif what == "shops":
                    shops = fetch_official_shops(*ctx, p["characterId"], p)
                    with self.lock:
                        if epoch != self.epoch:
                            return True
                        self.shops = shops
                        self._save_profile()
                        self.shop_error = (
                            "" if shops else "Bungie 未返回当前角色的在售商品。"
                        )
                        due = min(
                            (
                                datetime.fromisoformat(s["expiresAt"]).timestamp()
                                - time.time()
                                for s in shops
                            ),
                            default=900,
                        )
                        self.next_shops = time.monotonic() + max(15, min(900, due + 1))
        except Exception as exc:
            with self.lock:
                if epoch != self.epoch:
                    return True
                if what == "renew":
                    if isinstance(exc, Reauthorize):
                        client.session.pop("refresh", None)
                        self._expire()
                        self.error = public_message(exc)
                    else:
                        self.renew_error = "续期暂时失败，将在一分钟后重试。"
                        self.renew_retry = time.time() + 60
                        if time.time() >= client.session["expires"] and self.profile:
                            self.profile = {**self.profile, "activity": None}
                            self.cached = True
                    return True
                if isinstance(exc, Reauthorize):
                    self._expire()
                elif what == "shops":
                    self.shop_error = "角色商店读取失败。" + public_message(exc)
                    self.next_shops = time.monotonic() + 180
                    return True
                elif what == "activity":
                    self.activity_error = public_message(exc)
                    self.next_activity = time.monotonic() + 90
                    return True
                elif what == "profile":
                    # Retain the orbit cutoff across a transient failure, even
                    # when the retry has to discover memberships again.
                    self._clear_data(profile_retry=True)
                    self.next_profile = time.monotonic() + 120
                    self._restore()
                self.error = public_message(exc)
        finally:
            with self.lock:
                if epoch == self.epoch:
                    self.busy = False
            self.notify()
        return True

    def _run(self):
        while not self.stopped:
            try:
                if self._one():
                    continue
            except Exception as exc:
                with self.lock:
                    if isinstance(exc, Reauthorize):
                        self._expire()
                    if self.auth.state:
                        self.auth.clear()
                    self.error = public_message(exc)
                self.notify()
            self.wake.wait(0.7 if self.auth.state else 4)
            self.wake.clear()
