"""Public OpenAPI parameter binding, with a separate confirmation path for inventory actions."""

from __future__ import annotations
from functools import lru_cache
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote

if __package__:
    from .oauth_native import Problem
else:
    from oauth_native import Problem

SEARCH = {
    "User.SearchByGlobalNamePost": "/User/Search/GlobalName/{page}/",
    "Forum.GetRecruitmentThreadSummaries": "/Forum/Recruit/Summaries/",
    "GroupV2.GetRecommendedGroups": "/GroupV2/Recommended/{groupType}/{createDateRange}/",
    "GroupV2.GroupSearch": "/GroupV2/Search/",
    "GroupV2.GetGroupByNameV2": "/GroupV2/NameV2/",
    "Destiny2.SearchDestinyPlayerByBungieName": "/Destiny2/SearchDestinyPlayerByBungieName/{membershipType}/",
}


@lru_cache(maxsize=1)
def routes():
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    data = json.loads((root / "dist/bungie-api.json").read_text("utf8"))
    return {x["id"]: x for x in data["operations"]}


def query(client, action, values):
    op = routes().get(action)
    if (
        not op
        or (op["method"] != "GET" and SEARCH.get(action) != op["path"])
        or action == "Destiny2.AwaGetActionToken"
    ):
        raise Problem("这个接口不能在查询页调用。")
    if op["scopes"] and not client.session:
        raise Problem("请先登录，并确认应用权限包含 " + "、".join(op["scopes"]) + "。")
    path = op["path"]
    query, body = {}, {}
    for p in op["params"]:
        key = p["name"]
        v = str(values.get(key, "")).strip()
        if not v and not p["required"]:
            continue
        if not v or len(v) > 600 or any(not ch.isprintable() for ch in v):
            raise Problem("请检查参数 " + key + "。")
        if p["type"] == "integer" and not re.fullmatch(r"-?[0-9]{1,20}", v):
            raise Problem("参数 " + key + " 应为整数。")
        if p["kind"] == "path":
            if v in (".", "..") or any(c in v for c in "\\/%?#"):
                raise Problem("无效路径参数 " + key + "。")
            path = path.replace("{" + key + "}", quote(v, safe=""))
        elif p["kind"] == "body":
            body[key] = int(v) if p["type"] == "integer" else v
        elif p["kind"] == "query":
            query[key] = v
    if action == "Forum.GetRecruitmentThreadSummaries":
        ids = [v.strip() for v in body["threadIds"].split(",")]
        if len(ids) > 25 or any(not re.fullmatch("[0-9]{1,20}", v) for v in ids):
            raise Problem("请输入 1 到 25 个招募帖编号。")
        body = ids
    if action in SEARCH:
        raw = client.post(path, body)
    else:
        raw = client.get(path, query)
    text = json.dumps(raw, ensure_ascii=False, indent=2)
    if len(text) > 7_000_000:
        raise Problem("返回结果超过 700 万字符，请精简查询组件。")
    return text


def item_change(profile, member, action, arg):
    """Resolve every ID and field against the current authenticated inventory."""
    cid = profile["characterId"]
    ch = next(c for c in profile["characters"] if c["id"] == cid)
    base = {"characterId": cid, "membershipType": member["type"]}
    heading = member["platform"] + " · " + member["name"] + " · " + ch["role"]
    if action == "equipMany":
        if (
            not isinstance(arg, list)
            or not 2 <= len(arg) <= 8
            or len(set(arg)) != len(arg)
        ):
            raise Problem("请选择 2 到 8 件物品。")
        rows = [
            i
            for i in profile["items"]
            if i["instanceId"] in arg
            and i["location"] == "背包"
            and i.get("characterId") == cid
            and i["category"] in ("武器", "装备")
        ]
        if (
            len(rows) != len(arg)
            or len({i["slot"] for i in rows}) != len(arg)
            or any(
                sum(i["tier"] == "异域" and i["category"] == cat for i in rows) > 1
                for cat in ("装备", "武器")
            )
        ):
            raise Problem(
                "每个槽位只能选择一件当前角色背包内的装备，异域武器和护甲各限一件。"
            )
        return (
            "/Destiny2/Actions/Items/EquipItems/",
            {**base, "itemIds": arg},
            heading
            + "\n批量穿戴（可能部分成功）\n"
            + "\n".join(i["name"] + " · " + i["instanceId"] for i in rows),
        )
    if action == "equipLoadout":
        slot = next(
            (s for s in profile.get("loadouts", []) if str(s["index"]) == str(arg)),
            None,
        )
        if not slot:
            raise Problem("该配装槽位不可用。")
        return (
            "/Destiny2/Actions/Loadouts/EquipLoadout/",
            {**base, "loadoutIndex": slot["index"]},
            heading
            + "\n应用游戏内第 "
            + str(slot["index"] + 1)
            + " 套配装\n"
            + "、".join(slot["items"]),
        )
    row = next((i for i in profile["items"] if i["instanceId"] == arg), None)
    if (
        row
        and arg
        and action in ("track", "untrack")
        and row.get("quest")
        and row["characterId"] == cid
        and row["location"] == "背包"
        and row["tracked"] == (action == "untrack")
    ):
        return (
            "/Destiny2/Actions/Items/SetTrackedState/",
            {**base, "itemId": arg, "state": action == "track"},
            heading
            + "\n"
            + ("追踪任务" if action == "track" else "取消追踪")
            + "「"
            + row["name"]
            + "」",
        )
    if (
        not row
        or not arg
        or arg == "0"
        or row["category"] not in ("武器", "装备")
        or row["quantity"] != 1
    ):
        raise Problem("物品信息已更改，请同步档案。")
    location = row["location"]
    if location not in ("已装备", "背包", "仓库", "邮政") or (
        location != "仓库" and row["characterId"] != cid
    ):
        raise Problem("请先选择对应角色。")
    base["itemId"] = arg
    path = "/Destiny2/Actions/Items/"
    if action == "equip" and location == "背包":
        op, label = "EquipItem", "穿戴"
    elif (
        action in ("lock", "unlock")
        and row.get("lockable")
        and location != "邮政"
        and row["locked"] == (action == "unlock")
    ):
        op, label = "SetLockState", ("锁定" if action == "lock" else "解除锁定")
        base["state"] = action == "lock"
    elif action == "pull" and location == "邮政":
        op, label = "PullFromPostmaster", "从邮政领取"
        base.update(itemReferenceHash=row["hash"], stackSize=1)
    elif (action == "store" and location == "背包") or (
        action == "take" and location == "仓库"
    ):
        op, label = "TransferItem", ("存入仓库" if action == "store" else "从仓库取出")
        base.update(
            itemReferenceHash=row["hash"],
            stackSize=1,
            transferToVault=action == "store",
        )
    else:
        raise Problem("该物品当前不支持这个操作，请同步后检查位置和锁定状态。")
    return (
        path + op + "/",
        base,
        heading
        + "\n"
        + label
        + "「"
        + row["name"]
        + "」\n实例 "
        + arg
        + "\n"
        + " · ".join(row["perks"][:6]),
    )
